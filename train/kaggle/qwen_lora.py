"""Qwen2.5-Coder-3B-Instruct 에 LoRA 를 붙여 학습하고, Oracle 서버(llama.cpp)가 바로 쓰는 GGUF 어댑터로 바꿔 Hugging Face 공개 저장소에 올린다.
Kaggle 노트북(GPU, Internet On, Secrets 에 HF_TOKEN)에서:   python train/kaggle/qwen_lora.py job.json
job.json: {"target": "code"(기본, Qwen2.5-Coder-3B) | "chat"(Qwen3-4B-Instruct-2507), "upload": false 이면 HF 에 올리지 않고 adapter.gguf 만 남긴다(GitHub Actions 흐름 finch-train.yml 이 받아 간다),
           "data_url": "https://.../train.jsonl(.gz)" 또는 "data_file": "/kaggle/input/.../train.jsonl",
           "hf_repo": "아이디/taloric-coder-lora", "epochs": 1, "max_lines": 0, "rank": 16, "max_len": 2048, "lr": 0.0002}
자료 한 줄 모양은 기존 학습과 같다: {"messages": [{"role": "system|user|assistant", "content": "..."}, ...]}
끝나면 올라간 파일 이름이 마지막 줄에 나온다. 이 이름(저장소·파일)을 말해 주면 oracle/llm/active.json 에 적어 서버가 10분 안에 적용한다."""
import gzip
import json
import os
import random
import subprocess
import sys
import urllib.request

BASES = {"code": "Qwen/Qwen2.5-Coder-3B-Instruct", "chat": "Qwen/Qwen3-4B-Instruct-2507"}
BASE = BASES["code"]
W = "/kaggle/working" if os.path.isdir("/kaggle/working") else os.getcwd()


def run(cmd, **kw):
    print("$", " ".join(cmd), flush=True)
    subprocess.check_call(cmd, **kw)


def hf_token():
    t = os.environ.get("HF_TOKEN")
    if t:
        return t
    from kaggle_secrets import UserSecretsClient
    return UserSecretsClient().get_secret("HF_TOKEN")


def load_rows(job):
    if job.get("data_file"):
        raw = open(job["data_file"], "rb").read()
    else:
        with urllib.request.urlopen(job["data_url"], timeout=120) as r:
            raw = r.read()
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    rows = [json.loads(l) for l in raw.decode("utf-8").splitlines() if l.strip()]
    random.Random(7).shuffle(rows)
    n = int(job.get("max_lines") or 0)
    return rows[:n] if n else rows


def main(job):
    global BASE
    BASE = BASES[job.get("target", "code")]
    run([sys.executable, "-m", "pip", "install", "-q", "-U", "transformers", "peft", "bitsandbytes", "accelerate", "huggingface_hub", "gguf", "sentencepiece"])
    import torch
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig, Trainer, TrainingArguments

    tok = AutoTokenizer.from_pretrained(BASE)
    max_len = int(job.get("max_len", 2048))
    data = []
    for r in load_rows(job):
        msgs = r["messages"]
        if not msgs or msgs[-1]["role"] != "assistant":
            continue
        prompt = tok.apply_chat_template(msgs[:-1], tokenize=False, add_generation_prompt=True)
        p = tok(prompt, add_special_tokens=False)["input_ids"]
        a = tok(msgs[-1]["content"] + "<|im_end|>\n", add_special_tokens=False)["input_ids"]
        ids = (p + a)[:max_len]
        lab = ([-100] * len(p) + a)[:max_len]
        if any(x != -100 for x in lab):               # 답이 잘려 사라진 줄은 뺀다
            data.append({"input_ids": ids, "labels": lab})
    assert len(data) >= 50, "쓸 수 있는 줄이 너무 적어요: %d" % len(data)
    print("학습 줄 수", len(data), flush=True)

    bnb = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True, bnb_4bit_compute_dtype=torch.float16)
    model = AutoModelForCausalLM.from_pretrained(BASE, quantization_config=bnb, torch_dtype=torch.float16, device_map={"": 0})
    model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
    r = int(job.get("rank", 16))
    model = get_peft_model(model, LoraConfig(r=r, lora_alpha=2 * r, lora_dropout=0.05, task_type="CAUSAL_LM",
                                             target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]))

    def collate(b):
        m = max(len(x["input_ids"]) for x in b)
        pad = tok.pad_token_id if tok.pad_token_id is not None else tok.eos_token_id
        ids = torch.full((len(b), m), pad); lab = torch.full((len(b), m), -100); att = torch.zeros((len(b), m), dtype=torch.long)
        for i, x in enumerate(b):
            n = len(x["input_ids"]); ids[i, :n] = torch.tensor(x["input_ids"]); lab[i, :n] = torch.tensor(x["labels"]); att[i, :n] = 1
        return {"input_ids": ids, "labels": lab, "attention_mask": att}

    out = os.path.join(W, "qwen-out")
    args = TrainingArguments(output_dir=out, per_device_train_batch_size=1, gradient_accumulation_steps=16, num_train_epochs=float(job.get("epochs", 1)),
                             learning_rate=float(job.get("lr", 2e-4)), lr_scheduler_type="cosine", warmup_steps=5, fp16=True, optim="paged_adamw_8bit",
                             logging_steps=5, save_strategy="no", report_to="none", remove_unused_columns=False, max_grad_norm=0.3, seed=7)
    Trainer(model=model, args=args, train_dataset=data, data_collator=collate).train()
    adir = os.path.join(out, "adapter")
    model.save_pretrained(adir)

    # llama.cpp 의 변환기로 GGUF 어댑터를 만든다(기본 모델은 설정만 받아 간다)
    lc = os.path.join(W, "llama.cpp")
    if not os.path.isdir(lc):
        run(["git", "clone", "-q", "--depth", "1", "https://github.com/ggml-org/llama.cpp", lc])
    run([sys.executable, "-m", "pip", "install", "-q", "-r", os.path.join(lc, "requirements", "requirements-convert_lora_to_gguf.txt")])
    run([sys.executable, os.path.join(lc, "convert_lora_to_gguf.py"), "--base-model-id", BASE, "--outtype", "f16", "--outfile", os.path.join(out, "adapter.gguf"), adir])

    if job.get("upload") is False:
        import shutil
        shutil.copy(os.path.join(out, "adapter.gguf"), os.path.join(W, "adapter.gguf"))   # 결과 내려받기에는 이 파일만 남긴다
        shutil.rmtree(out, ignore_errors=True)
        shutil.rmtree(lc, ignore_errors=True)
        print("\n만들었어요: %s (올리기는 건너뜀)" % os.path.join(W, "adapter.gguf"), flush=True)
        return
    from huggingface_hub import HfApi
    api = HfApi(token=hf_token())
    repo = job["hf_repo"]
    api.create_repo(repo, repo_type="model", private=False, exist_ok=True)
    api.upload_file(path_or_fileobj=os.path.join(out, "adapter.gguf"), path_in_repo="adapter.gguf", repo_id=repo)
    print("\n올렸어요: 저장소 %s / 파일 adapter.gguf (공개)" % repo, flush=True)


if __name__ == "__main__":
    main(json.load(open(sys.argv[1] if len(sys.argv) > 1 else "job.json")))
