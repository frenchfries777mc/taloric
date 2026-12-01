"""lib.py, train.py, eval.py, package.py 를 한 파일짜리 카글 노트북(taloric-train.ipynb)으로 묶는다.  사용: python3 build_nb.py"""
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
# Taloric 학습 노트북

위키를 읽고 답하는 행동을 Llama 3.2 11B Vision Instruct의 **글 부분**에 LoRA로 가르친다. 끝나면 클라우드플레어 규격 어댑터가 나온다.

**준비 (한 번만)**
1. 오른쪽 **Settings**: Accelerator는 **GPU T4 x2**, Internet **On**.
2. 자료는 올릴 필요가 없다. 아래 `DATA = "round2"` 이면 노트북이 Taloric 저장소에서 2차 학습자료를 알아서 받아 온다(Internet On 필요). 직접 올린 데이터셋을 쓰려면 `DATA = ""` 로 두고 Input에 붙인다.
3. **Add-ons → Secrets**에서 `HF_TOKEN`을 이 노트북에 **연결(Attach)** 한다. 이미 등록돼 있어도 노트북마다 연결해야 읽힌다. 기본 모델은 로그인 없이 받을 수 있는 `unsloth` 복사본이라 없어도 돌아가지만, 있으면 받는 속도 제한이 덜하다. 토큰 값은 화면에 출력하지 않는다.

**순서** — 아래 `MODE`를 바꿔 가며 위에서 아래로 돌린다. 한 번에 한 모드만.

| MODE | 하는 일 | 걸리는 시간 | 한도 |
|---|---|---|---|
| `bench` | 속도만 잰다. 8스텝. 전체 학습이 몇 시간 걸릴지 알려 준다. | 약 10분(모델 받기 포함 20분) | 약 0.3시간 |
| `smoke` | 12스텝만 학습해 어댑터를 만든다. 클라우드플레어가 받아 주는지 시험하는 용도다. | 약 15분 | 약 0.4시간 |
| `full` | 본 학습. N_GPU=2, EPOCHS=1일 때 약 7~8시간 예상(측정 전). 시간 한도(기본 11시간)에 닿으면 체크포인트를 저장하고 멈춘다. | 약 7~8시간 | 약 7~8시간 |

**끝나면 세션을 바로 끈다.** 켜 둔 시간도 주간 GPU 한도에서 빠진다. 한도를 아끼려면 Save Version → Save & Run All(Commit)로 돌리면 끝난 뒤 저절로 꺼진다.
""")

code("""
# ---- 설정 ----
DATA = "round2"           # "round2" = 2차 자료 12,000줄(자동으로 받아 옴) / "round2_new" = 새 종류 3,500줄만 / "" = Input에 붙인 데이터셋 사용
MODE = "smoke"            # "bench"(했음) → "smoke" → "full"
N_GPU = 1                 # smoke는 1. full은 2로 바꾼다(T4 x2일 때). 2장이면 약 2배 빠르고 한도는 시간 기준이라 절반만 쓴다
MODEL = "unsloth/Llama-3.2-11B-Vision-Instruct"
EPOCHS = 1                # 1바퀴. 1장은 약 26시간, 2장은 약 13시간 예상이라 2바퀴는 한 번에 안 들어간다
EFF_BATCH = 16            # 한 번 갱신할 때 보는 줄 수
LR = 1.5e-4
RANK = 32                 # 클라우드플레어는 32까지
ALPHA = 64
MAX_LEN = 2048            # 이보다 긴 줄은 뺀다
TIME_BUDGET_H = 11        # 이 시간이 지나면 저장하고 멈춘다 (카글 한 번에 최대 12시간)
N_EVAL = 60               # 평가에서 던질 질문 수 (200개 중)
COMPARE_BASE = False      # True 면 학습 전 모델도 같은 질문으로 채점해 비교한다 (시간이 두 배)
RESUME_FROM = ""          # 이어서 학습할 체크포인트 폴더(이전 세션 결과를 Input에 추가한 경우)

import json, os, torch
os.environ["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"
try:
    from kaggle_secrets import UserSecretsClient
    os.environ["HF_TOKEN"] = UserSecretsClient().get_secret("HF_TOKEN")   # 값은 출력하지 않는다
    print("HF_TOKEN: 연결됨")
except Exception:
    print("HF_TOKEN: 연결 안 됨 (Add-ons → Secrets에서 Attach). 없어도 기본 모델은 받을 수 있어요.")
json.dump({"mode": MODE, "model": MODEL, "epochs": EPOCHS, "eff_batch": EFF_BATCH, "lr": LR, "rank": RANK, "alpha": ALPHA,
           "max_len": MAX_LEN, "time_budget_h": TIME_BUDGET_H, "n_eval": N_EVAL, "compare_base": COMPARE_BASE,
           "resume_from": RESUME_FROM, "data": DATA}, open("config.json", "w"))
print("GPU", torch.cuda.device_count(), "장:", [torch.cuda.get_device_name(i) for i in range(torch.cuda.device_count())])
""")

code("!pip -q install -U transformers peft bitsandbytes accelerate safetensors 2>&1 | tail -2")
code(script("lib.py"))
code(script("train.py"))
md("""
## 학습 실행
`bench`는 맨 아래 숫자만 보면 된다: **스텝당 몇 초 → 전체 몇 시간**. 메모리 부족(OOM)이 나면 `MAX_LEN`을 1536으로 줄인다. loss가 `nan`이면 알려 달라.
""")
code("""
import subprocess, sys
cmd = ["python", "train.py"] if N_GPU == 1 else ["accelerate", "launch", "--multi_gpu", "--num_processes", str(N_GPU), "--mixed_precision", "fp16", "train.py"]
p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
for line in p.stdout:
    print(line, end="")
print("종료 코드", p.wait())
""")
md("## 평가 (MODE가 smoke나 full일 때)\n평가용 글에서 뽑은 질문에 답하게 해서 자동 채점한다. 답이 있는 질문, 모르는 질문, 숨은 명령 따라 하기를 본다.")
code(script("eval.py"))
code("!python eval.py")
md("## 포장\n클라우드플레어 규격으로 정리하고, 내 컴퓨터에서 올릴 명령을 알려 준다. 만든 `adapter_cf.zip`은 오른쪽 Output에서 받는다.")
code(script("package.py"))
code("!python package.py")

nb = {"cells": cells, "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
                                    "language_info": {"name": "python"}}, "nbformat": 4, "nbformat_minor": 5}
path = os.path.join(HERE, "taloric-train.ipynb")
json.dump(nb, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("만들었어요:", path, len(cells), "칸")
