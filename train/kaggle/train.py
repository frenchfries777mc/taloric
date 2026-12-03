"""QLoRA 학습 (Llama 3.2 11B Vision Instruct의 글 부분만).  config.json 을 읽는다.
한 장: python train.py   /   두 장: accelerate launch --multi_gpu --num_processes 2 train.py"""
import json
import math
import os
import random
import time

import torch
from peft import LoraConfig, get_peft_model
from transformers import (AutoTokenizer, BitsAndBytesConfig, MllamaForConditionalGeneration, Trainer,
                          TrainerCallback, TrainingArguments)
from transformers.trainer_utils import get_last_checkpoint

import lib

cfg = json.load(open("config.json"))
MODE = cfg["mode"]                       # bench | smoke | full
OUT = "/kaggle/working/taloric" if os.path.isdir("/kaggle/working") else "./taloric-out"
ADAPTER, CKPT = os.path.join(OUT, "adapter"), os.path.join(OUT, "ckpt")
RANK = int(os.environ.get("LOCAL_RANK", 0))
WORLD = int(os.environ.get("WORLD_SIZE", 1))
random.seed(7)


def log(*a):
    if RANK == 0:
        print(*a, flush=True)


# ---------- 자료 ----------
rows = lib.read_jsonl(lib.find_file("train.jsonl", cfg.get("data_dir", ""), cfg.get("data", "")))
tok = AutoTokenizer.from_pretrained(cfg["model"])
if tok.pad_token_id is None:
    tok.pad_token = "<|finetune_right_pad_id|>" if "<|finetune_right_pad_id|>" in tok.get_vocab() else tok.eos_token
log("대화 틀 예시 (이 모양 그대로 서비스에서도 보내야 해요):\n" + lib.render_prompt(tok, rows[0]["messages"])[:700] + "\n...")

data, dropped = [], 0
for r in rows:
    e = lib.encode_row(tok, r["messages"], cfg["max_len"])
    if e is None:
        dropped += 1
    else:
        data.append(e)
lens = [len(d["input_ids"]) for d in data]
total_tok = sum(lens)
log("줄 수 %d (너무 길어 뺀 줄 %d) / 평균 %d토큰, 95%% %d토큰, 합계 %.2fM토큰(한 번 훑는 양)"
    % (len(data), dropped, total_tok / max(1, len(lens)), lib.percentile(lens, 0.95), total_tok / 1e6))
random.shuffle(data)
max_lines = int(cfg.get("max_lines") or 0)       # 0 이면 전부. 세션 시간 안에 끝나도록 줄 수를 줄이는 데 쓴다
if max_lines and len(data) > max_lines:
    data = data[:max_lines]
    lens = [len(d["input_ids"]) for d in data]
    total_tok = sum(lens)
    log("시간 안에 끝내려고 %d줄만 써요 (합계 %.2fM토큰)" % (len(data), total_tok / 1e6))

eff = cfg["eff_batch"]
acc = max(1, eff // WORLD)
steps_per_epoch = math.ceil(len(data) / (acc * WORLD))
total_steps = steps_per_epoch * cfg["epochs"]
max_steps = {"bench": 8, "smoke": 12}.get(MODE, -1)
log("모드 %s / 한 번에 %d줄 / 에포크당 %d스텝 / 전체 %d스텝 / GPU %d장" % (MODE, acc * WORLD, steps_per_epoch, total_steps, WORLD))


class DS(torch.utils.data.Dataset):
    def __len__(self):
        return len(data)

    def __getitem__(self, i):
        return data[i]


def collate(batch):
    m = max(len(b["input_ids"]) for b in batch)
    ids = torch.full((len(batch), m), tok.pad_token_id, dtype=torch.long)
    lab = torch.full((len(batch), m), -100, dtype=torch.long)
    att = torch.zeros((len(batch), m), dtype=torch.long)
    for i, b in enumerate(batch):
        n = len(b["input_ids"])
        ids[i, :n] = torch.tensor(b["input_ids"])
        lab[i, :n] = torch.tensor(b["labels"])
        att[i, :n] = 1
    return {"input_ids": ids, "labels": lab, "attention_mask": att}


# ---------- 모델 ----------
bnb = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True,
                         bnb_4bit_compute_dtype=torch.float16,
                         llm_int8_skip_modules=["vision_model", "multi_modal_projector"])
model = MllamaForConditionalGeneration.from_pretrained(
    cfg["model"], quantization_config=bnb, torch_dtype=torch.float16, device_map={"": "cuda:%d" % RANK})
model.config.use_cache = False
model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
model.enable_input_require_grads()
lora = LoraConfig(r=cfg["rank"], lora_alpha=cfg["alpha"], lora_dropout=0.05,
                  target_modules=r".*language_model.*self_attn\.(q_proj|k_proj|v_proj|o_proj)")
model = get_peft_model(model, lora)
if RANK == 0:
    model.print_trainable_parameters()


# ---------- 시간 재기와 멈추기 ----------
def stop_everywhere(flag):
    """GPU가 여러 장이면 0번 GPU의 결정을 모두에게 똑같이 전한다(한 장만 멈추면 나머지가 영원히 기다린다)."""
    if WORLD == 1 or not torch.distributed.is_initialized():
        return flag
    t = torch.tensor([1 if flag else 0], device="cuda:%d" % RANK)
    torch.distributed.broadcast(t, src=0)
    return bool(t.item())


class Clock(TrainerCallback):
    def __init__(self):
        self.t0 = time.time()
        self.t_first = None

    def on_step_end(self, args, state, control, **kw):
        now = time.time()
        if state.global_step == 1:
            self.t_first = now                       # 첫 스텝은 준비 시간이 섞여서 뺀다
        if MODE == "full" and RANK == 0 and state.global_step >= 3 and self.t_first and (state.global_step in (3, 10) or state.global_step % 25 == 0):
            per = (now - self.t_first) / (state.global_step - 1)
            left = per * (state.max_steps - state.global_step) / 3600
            used = (now - self.t0) / 3600
            print("스텝 %d/%d: 스텝당 %.1f초 / 지금까지 %.1f시간, 남은 예상 %.1f시간%s" % (
                state.global_step, state.max_steps, per, used, left,
                "  ← 시간 한도(%.1f시간) 안에 못 끝나요. 한도에 닿으면 저장하고 멈추니 새 세션에서 이어 하세요" % cfg["time_budget_h"] if used + left > cfg["time_budget_h"] else ""), flush=True)
        if MODE == "bench" and RANK == 0 and state.global_step >= 2 and self.t_first:
            per = (now - self.t_first) / (state.global_step - 1)
            print("스텝 %d: 스텝당 %.1f초 → 전체 %d스텝이면 약 %.1f시간" % (state.global_step, per, total_steps, per * total_steps / 3600), flush=True)
        if MODE == "full":
            if stop_everywhere(now - self.t0 > cfg["time_budget_h"] * 3600):
                log("시간 한도에 닿아 체크포인트를 저장하고 멈춰요.")
                control.should_save = True
                control.should_training_stop = True


# warmup_ratio는 transformers 5에서 없어졌고 warmup_steps는 4.x에서 정수만 받아서, 정수 스텝으로 계산해 넘긴다
warmup = 1 if max_steps > 0 else max(1, math.ceil(0.03 * total_steps))
args = TrainingArguments(
    output_dir=CKPT, per_device_train_batch_size=1, gradient_accumulation_steps=acc,
    num_train_epochs=cfg["epochs"], max_steps=max_steps, learning_rate=cfg["lr"], lr_scheduler_type="cosine",
    warmup_steps=warmup, weight_decay=0.0, max_grad_norm=0.3, fp16=True, optim="paged_adamw_8bit",
    logging_steps=5, save_strategy="no" if MODE != "full" else "steps", save_steps=25, save_total_limit=2,
    report_to="none", remove_unused_columns=False, dataloader_num_workers=2, ddp_find_unused_parameters=False,
    seed=7, gradient_checkpointing=False)
trainer = Trainer(model=model, args=args, train_dataset=DS(), data_collator=collate, callbacks=[Clock()])

def find_resume():
    """직접 적은 폴더 > (full 일 때) 이 세션의 ckpt 와 Input 에 붙인 이전 세션 결과 중 가장 많이 학습한 체크포인트."""
    r = cfg.get("resume_from")
    if r and r != "auto":
        return r
    if MODE != "full":
        return None
    import glob
    cands = [get_last_checkpoint(CKPT)] if os.path.isdir(CKPT) else []   # 체크포인트가 아직 없으면 None 이 들어온다
    cands += glob.glob("/kaggle/input/**/checkpoint-*", recursive=True)
    best, best_step = None, -1
    for c in cands:
        if not c:
            continue
        try:
            step = int(os.path.basename(c).rsplit("-", 1)[1])
        except (ValueError, IndexError, TypeError, AttributeError):
            continue
        if c and os.path.isfile(os.path.join(c, "trainer_state.json")) and step > best_step:
            best, best_step = c, step
    return best


resume = find_resume()
log("이어서 학습: %s" % resume if resume else "처음부터 학습")
trainer.train(resume_from_checkpoint=resume or None)
finished = trainer.state.global_step >= trainer.state.max_steps

if MODE != "bench":
    trainer.save_model(ADAPTER)
    if RANK == 0:
        json.dump({"rows": len(data), "dropped": dropped, "avg_tokens": total_tok / max(1, len(lens)), "mode": MODE,
                   "steps": trainer.state.global_step, "total_steps": trainer.state.max_steps, "finished": finished},
                  open(os.path.join(OUT, "train_stats.json"), "w"))
        log("어댑터를 저장했어요:", ADAPTER)
        flag = os.path.join(OUT, "PARTIAL")            # 노트북이 평가·포장을 건너뛰는 데 쓴다
        if finished:
            if os.path.exists(flag):
                os.remove(flag)
        else:
            open(flag, "w").write("%d/%d" % (trainer.state.global_step, trainer.state.max_steps))
            log("아직 다 못 배웠어요(%d/%d스텝). 이 세션이 끝나면 새 세션에서 이어서 하세요." % (trainer.state.global_step, trainer.state.max_steps))
