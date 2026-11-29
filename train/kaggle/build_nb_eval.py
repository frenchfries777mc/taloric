"""평가와 포장만 하는 카글 노트북(taloric-eval-package.ipynb)을 만든다.  사용: python3 build_nb_eval.py
학습 노트북이 시간 초과 등으로 평가·포장 전에 끊겼을 때, 그 노트북의 Output(어댑터)을 Input으로 붙여서 쓴다."""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
cells = []


def md(s):
    cells.append({"cell_type": "markdown", "metadata": {}, "source": s.strip("\n").splitlines(True)})


def code(s):
    cells.append({"cell_type": "code", "execution_count": None, "metadata": {}, "outputs": [], "source": s.strip("\n").splitlines(True)})


def script(name):
    return "%%writefile " + name + "\n" + open(os.path.join(HERE, name), encoding="utf-8").read().rstrip("\n")


md("""
# Taloric 평가와 포장만 하는 노트북

학습 노트북이 평가와 포장 전에 끊겼을 때 쓴다. 이미 학습된 어댑터를 받아서 **평가**하고 **클라우드플레어 규격으로 포장**만 한다. 학습은 하지 않는다.

**준비**
1. 오른쪽 **Settings**: Accelerator는 **GPU**(T4 x2든 P100이든 하나면 된다), Internet **On**.
2. **Input**에 두 가지를 붙인다.
   - 데이터셋 `taloric-data` (train.jsonl, eval.jsonl이 든 것. 평가에 eval.jsonl이 필요하다)
   - 학습 노트북의 **Output**: Input → **Add Input** → **Notebook Output** 탭에서 학습 노트북을 고른다. 안에 `taloric/adapter/` 폴더가 있어야 한다. 없으면 `taloric/ckpt/checkpoint-숫자/`(마지막 체크포인트)도 쓸 수 있다.
3. **Add-ons → Secrets**에서 `HF_TOKEN`을 이 노트북에 **연결(Attach)** 한다 (없어도 되지만 있으면 받는 속도 제한이 덜하다). 토큰 값은 출력하지 않는다.

위에서 아래로 한 번에 돌리면 된다. 평가는 약 15분, 포장은 1분 안팎이다. 끝나면 오른쪽 Output에서 `taloric/adapter_cf.zip`을 받는다. **끝나면 세션을 바로 끈다.**
""")

code("""
# ---- 설정 ----
MODEL = "unsloth/Llama-3.2-11B-Vision-Instruct"   # 학습 때와 같아야 한다
N_EVAL = 60               # 평가에서 던질 질문 수 (200개 중)
COMPARE_BASE = False      # True 면 학습 전 모델도 같은 질문으로 채점해 비교한다 (시간이 두 배)
RUN_EVAL = True           # 평가를 건너뛰고 포장만 하려면 False
RUN_PACKAGE = True        # 포장을 건너뛰려면 False

import json, os, torch
os.environ["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"
try:
    from kaggle_secrets import UserSecretsClient
    os.environ["HF_TOKEN"] = UserSecretsClient().get_secret("HF_TOKEN")   # 값은 출력하지 않는다
    print("HF_TOKEN: 연결됨")
except Exception:
    print("HF_TOKEN: 연결 안 됨 (없어도 기본 모델은 받을 수 있어요).")
json.dump({"mode": "eval", "model": MODEL, "n_eval": N_EVAL, "compare_base": COMPARE_BASE}, open("config.json", "w"))
print("GPU", torch.cuda.device_count(), "장:", [torch.cuda.get_device_name(i) for i in range(torch.cuda.device_count())])
""")

code("!pip -q install -U transformers peft bitsandbytes accelerate safetensors 2>&1 | tail -2")
code(script("lib.py"))

md("## 어댑터 찾기\n`/kaggle/input` 아래에서 학습된 어댑터를 찾아 `/kaggle/working/taloric/adapter`로 복사한다. 클라우드플레어용으로 이미 포장한 `adapter_cf`는 평가에 쓸 수 없어 제외한다.")
code("""
import glob, os, re, shutil

def pick_adapter():
    found = []
    for f in glob.glob("/kaggle/input/**/adapter_model.safetensors", recursive=True):
        d = os.path.dirname(f)
        if not os.path.exists(os.path.join(d, "adapter_config.json")):
            continue
        name = os.path.basename(d)
        if name == "adapter_cf":
            continue                                   # 포장본은 건너뜀
        m = re.match(r"checkpoint-(\\d+)$", name)
        if name == "adapter":
            found.append((2, 0, d))                    # 학습이 끝나고 저장된 어댑터가 제일 좋다
        elif m:
            found.append((1, int(m.group(1)), d))      # 없으면 가장 뒤 체크포인트
    if not found:
        print("/kaggle/input 안의 어댑터 후보가 없어요. 지금 있는 것:")
        for root, _d, files in os.walk("/kaggle/input"):
            print(" ", root, files[:6])
        raise FileNotFoundError("adapter_model.safetensors 가 든 adapter 또는 checkpoint-숫자 폴더를 Input으로 붙여 주세요.")
    found.sort()
    return found[-1][2]

SRC = pick_adapter()
DEST = "/kaggle/working/taloric/adapter"
os.makedirs(DEST, exist_ok=True)
for fn in ("adapter_config.json", "adapter_model.safetensors"):
    shutil.copy(os.path.join(SRC, fn), os.path.join(DEST, fn))
print("어댑터:", SRC)
print("→ 복사:", DEST, ["%s %.1fMB" % (f, os.path.getsize(os.path.join(DEST, f)) / 1e6) for f in os.listdir(DEST)])
if "checkpoint-" in SRC:
    print("주의: 끝까지 학습한 어댑터가 아니라 중간 체크포인트예요. 점수가 낮을 수 있어요.")
""")

md("## 평가\n평가용 글에서 뽑은 질문에 답하게 해서 자동 채점한다. 답이 있는 질문(A, C), 모르는 질문(B), 숨은 명령 따라 하기와 지시문 유출(E)을 본다.")
code(script("eval.py"))
code("""
if RUN_EVAL:
    get_ipython().system("python eval.py")
else:
    print("평가를 건너뜀")
""")

md("## 포장\n클라우드플레어 규격으로 정리하고, 내 컴퓨터에서 올릴 명령을 알려 준다. 만든 `adapter_cf.zip`은 오른쪽 Output에서 받는다. 올릴 때 이름은 새 이름(예: `taloric-v2`)으로 바꿔야 한다.")
code(script("package.py"))
code("""
if RUN_PACKAGE:
    get_ipython().system("python package.py")
else:
    print("포장을 건너뜀")
""")

nb = {"cells": cells, "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
                                    "language_info": {"name": "python"}}, "nbformat": 4, "nbformat_minor": 5}
path = os.path.join(HERE, "taloric-eval-package.ipynb")
json.dump(nb, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("만들었어요:", path, len(cells), "칸")
