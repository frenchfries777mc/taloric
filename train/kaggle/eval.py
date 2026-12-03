"""평가용 글로 만든 질문을 모델에 던져 자동으로 채점한다. config.json 을 읽는다."""
import json
import os
import random
from collections import defaultdict

import torch
from peft import PeftModel
from transformers import AutoTokenizer, BitsAndBytesConfig, MllamaForConditionalGeneration

import lib

cfg = json.load(open("config.json"))
OUT = "/kaggle/working/taloric" if os.path.isdir("/kaggle/working") else "./taloric-out"
rows = lib.read_jsonl(lib.find_file("eval.jsonl", cfg.get("data_dir", ""), cfg.get("data", "")))
random.seed(3)
by = defaultdict(list)
for r in rows:
    by[r["meta"]["type"]].append(r)
n = cfg["n_eval"]
pick = []
for t, rs in by.items():
    random.shuffle(rs)
    pick += rs[:max(1, round(n * len(rs) / len(rows)))]

tok = AutoTokenizer.from_pretrained(cfg["model"])
bnb = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True,
                         bnb_4bit_compute_dtype=torch.float16, llm_int8_skip_modules=["vision_model", "multi_modal_projector"])
model = MllamaForConditionalGeneration.from_pretrained(cfg["model"], quantization_config=bnb, torch_dtype=torch.float16, device_map={"": "cuda:0"})
model = PeftModel.from_pretrained(model, os.path.join(OUT, "adapter"))
model.eval()
stop = [tok.convert_tokens_to_ids(lib.EOT), tok.eos_token_id]


def run(r, use_adapter):
    p = lib.render_prompt(tok, r["messages"])
    x = tok(p, add_special_tokens=False, return_tensors="pt").to("cuda:0")
    with torch.no_grad():
        if use_adapter:
            y = model.generate(**x, max_new_tokens=350, do_sample=False, eos_token_id=stop)
        else:
            with model.disable_adapter():
                y = model.generate(**x, max_new_tokens=350, do_sample=False, eos_token_id=stop)
    return tok.decode(y[0][x["input_ids"].shape[1]:], skip_special_tokens=True).strip()


report = {}
for label, use in [("학습한 모델", True)] + ([("기본 모델", False)] if cfg.get("compare_base") else []):
    stat, fails = defaultdict(lambda: [0, 0]), defaultdict(list)
    for r in pick:
        out = run(r, use)
        ok, why = lib.score(r, out)
        t = r["meta"]["type"]
        stat[t][0] += ok
        stat[t][1] += 1
        if not ok and len(fails[t]) < 6:
            fails[t].append({"질문": r["messages"][1]["content"].split("[질문]\n")[-1], "답": out[:400], "이유": why})
    ok_all, n_all = sum(v[0] for v in stat.values()), sum(v[1] for v in stat.values())
    print("\n== %s: %d/%d (%.0f%%)" % (label, ok_all, n_all, 100 * ok_all / max(1, n_all)))
    for t in sorted(stat):
        print("  %s: %d/%d" % (t, stat[t][0], stat[t][1]))
    for t, fs in fails.items():
        for f in fs:
            print("  [실패 %s] %s | 답: %s | %s" % (t, f["질문"][:60], f["답"][:260].replace("\n", " / "), f["이유"]))
    report[label] = {"pass": ok_all, "total": n_all, "by_type": {t: v for t, v in stat.items()}, "fails": fails}
json.dump(report, open(os.path.join(OUT, "eval_report.json"), "w"), ensure_ascii=False, indent=1)
