"""학습한 어댑터를 클라우드플레어 규격(adapter_config.json + adapter_model.safetensors, 300MB 미만, rank 32 이하)으로 정리한다."""
import json
import os
import shutil

from safetensors.torch import load_file, save_file

import lib

CF_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct"
OUT = "/kaggle/working/taloric" if os.path.isdir("/kaggle/working") else "./taloric-out"
SRC, DST = os.path.join(OUT, "adapter"), os.path.join(OUT, "adapter_cf")
os.makedirs(DST, exist_ok=True)

cfg = json.load(open(os.path.join(SRC, "adapter_config.json")))
w = load_file(os.path.join(SRC, "adapter_model.safetensors"))
keep = {k: v.to("cpu").half().contiguous() for k, v in w.items() if "language_model" in k and "self_attn" in k}
print("가중치 %d개 중 %d개를 남겼어요(그림 부분 제외)." % (len(w), len(keep)))
assert keep, "남은 가중치가 없어요"
save_file(keep, os.path.join(DST, "adapter_model.safetensors"), metadata={"format": "pt"})

cfg.update({"model_type": "llama", "task_type": "CAUSAL_LM", "target_modules": ["q_proj", "k_proj", "v_proj", "o_proj"]})
json.dump(cfg, open(os.path.join(DST, "adapter_config.json"), "w"), indent=2)

mb = os.path.getsize(os.path.join(DST, "adapter_model.safetensors")) / 1e6
print("rank %s, 크기 %.1fMB" % (cfg.get("r"), mb))
assert cfg.get("r", 99) <= 32, "rank가 32를 넘어요"
assert mb < 300, "300MB를 넘어요"
sample = json.loads(open(lib.find_file("eval.jsonl", json.load(open("config.json")).get("data_dir", ""), json.load(open("config.json")).get("data", ""))).readline())
from transformers import AutoTokenizer
tok = AutoTokenizer.from_pretrained(json.load(open("config.json"))["model"])
open(os.path.join(OUT, "prompt_example.txt"), "w").write(lib.render_prompt(tok, sample["messages"]))
shutil.make_archive(os.path.join(OUT, "adapter_cf"), "zip", DST)
print("\n이 폴더를 받아서 내 컴퓨터에서 올리세요 (토큰은 채팅에 올리지 마세요):\n  %s\n" % DST)
print("  npx wrangler ai finetune create %s taloric-v1 ./adapter_cf" % CF_MODEL)
print("\n시험 호출 (prompt_example.txt 의 글을 prompt 에 넣고 raw 로 보내요):")
print('  curl https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/ai/run/%s -H "Authorization: Bearer $TOKEN" \\' % CF_MODEL)
print('    -d \'{"raw": true, "lora": "taloric-v1", "max_tokens": 300, "prompt": "<prompt_example.txt 내용>"}\'')
