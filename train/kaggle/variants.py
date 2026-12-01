"""학습한 어댑터를 Cloudflare 가 받아 줄 만한 모양 다섯 가지로 만든다.
Cloudflare 는 LoRA 가중치의 이름표 모양이 맞지 않으면 올리는 건 받아 주고 부를 때 3043(Internal Server Error)을 낸다.
어느 모양이 맞는지 문서에 없어서, 모양을 바꿔 가며 올려 보고 되는 것을 쓴다(올리고 시험하는 쪽은 Worker 의 loratrain.js).
이 파일은 torch 없이 numpy 와 safetensors 만 쓴다."""
import json
import os
import re

import numpy as np
from safetensors.numpy import load_file, save_file

KEY = re.compile(r"layers\.(\d+)\.self_attn\.([qkvo])_proj\.(lora_[AB])")

# (이름 번호, 이름표 종류, 남길 projection). 33_try_lora.py 의 변형 다섯 가지와 같다.
VARIANTS = [
    ("t1", "llama", "qkvo"),        # 글 전용 라마와 같은 이름표
    ("t2", "llama", "qv"),
    ("t3", "mllama_lm", "qkvo"),    # 그림 모델의 글 부분 이름표
    ("t4", "same", "qv"),           # 학습한 그대로의 이름표
    ("t5", "same", "qkvo"),
]


def parse(weights):
    """각 가중치를 (층, q/k/v/o, lora_A/B) 로 푼다. 알아볼 수 없는 이름은 other 로 모은다."""
    items, other = {}, []
    for k, v in weights.items():
        m = KEY.search(k)
        if m:
            items[(int(m.group(1)), m.group(2), m.group(3))] = (k, v)
        else:
            other.append(k)
    return items, other


def build(items, kind, projs):
    out = {}
    for (layer, p, ab), (orig, v) in items.items():
        if p not in projs:
            continue
        v = np.ascontiguousarray(v.astype(np.float16))
        if kind == "llama":
            name = "base_model.model.model.layers.%d.self_attn.%s_proj.%s.weight" % (layer, p, ab)
        elif kind == "mllama_lm":
            name = "base_model.model.language_model.model.layers.%d.self_attn.%s_proj.%s.weight" % (layer, p, ab)
        else:
            name = orig
        out[name] = v
    return out


def config_for(base_cfg, projs):
    cfg = dict(base_cfg)
    cfg["model_type"] = "llama"
    cfg["task_type"] = "CAUSAL_LM"
    cfg["target_modules"] = [p + "_proj" for p in projs]
    cfg["rank_pattern"] = {}
    cfg["alpha_pattern"] = {}
    cfg.pop("modules_to_save", None)
    return cfg


def write_variants(src, dst, only=None):
    """src: adapter_model.safetensors 와 adapter_config.json 이 든 폴더. dst/<id>/ 에 변형을 쓴다.
    only: 만들 번호 목록(예: ["t3"]). 비우면 다섯 가지 모두. 돌려주는 값: {"variants": [...], "info": {...}} (모두 글자·숫자, 가중치는 없다)."""
    cfg = json.load(open(os.path.join(src, "adapter_config.json")))
    weights = load_file(os.path.join(src, "adapter_model.safetensors"))
    items, other = parse(weights)
    if not items:
        raise SystemExit("self_attn LoRA 가중치를 못 찾았어요. 이름표 예: %s" % list(weights)[:4])
    info = {
        "weights": len(weights), "self_attn": len(items), "unrecognized": other[:5], "layers": sorted({k[0] for k in items})[:3] + ["..."] + sorted({k[0] for k in items})[-2:],
        "key_examples": list(weights)[:4], "shape_examples": {k: list(weights[k].shape) for k in list(weights)[:4]}, "dtype": str(next(iter(weights.values())).dtype),
        "config": {k: cfg.get(k) for k in ("r", "lora_alpha", "peft_type", "task_type", "model_type", "target_modules", "base_model_name_or_path", "bias", "use_rslora", "use_dora")},
    }
    made = []
    for vid, kind, projs in VARIANTS:
        if only and vid not in only:
            continue
        ws = build(items, kind, projs)
        d = os.path.join(dst, vid)
        os.makedirs(d, exist_ok=True)
        save_file(ws, os.path.join(d, "adapter_model.safetensors"), metadata={"format": "pt"})
        json.dump(config_for(cfg, projs), open(os.path.join(d, "adapter_config.json"), "w"), indent=2)
        mb = os.path.getsize(os.path.join(d, "adapter_model.safetensors")) / 1e6
        made.append({"id": vid, "kind": kind, "projs": projs, "mb": round(mb, 1), "tensors": len(ws), "example": next(iter(ws))})
    return {"variants": made, "info": info}


if __name__ == "__main__":
    import sys
    r = write_variants(sys.argv[1], sys.argv[2], sys.argv[3].split(",") if len(sys.argv) > 3 else None)
    print(json.dumps(r, ensure_ascii=False, indent=1))
