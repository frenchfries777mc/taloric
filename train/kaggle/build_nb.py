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

> **시작하기: 오른쪽 Settings에서 Accelerator = GPU T4 x2, Internet = On 으로 맞추고, 위 메뉴 Run → Run All (또는 Save Version → Save & Run All). 설정 칸은 건드리지 않아도 된다.**

위키를 읽고 답하는 행동을 Llama 3.2 11B Vision Instruct의 **글 부분**에 LoRA로 가르친다. 끝나면 클라우드플레어 규격 어댑터가 나온다.

**기본값 = 본 학습(`full`)** — 2차 자료 12,000줄 중 6,400줄(400스텝)을 GPU 두 장으로 돌린다. 한 장일 때 스텝당 약 102초(측정)라서 12,000줄을 한 장으로 돌리면 약 21시간, 두 장이어도 약 10~11시간이라 카글 한 세션(약 9시간)에 안 들어간다. 그래서 줄 수를 줄여 약 6시간(예상, 두 장 속도는 아직 못 쟀다)에 끝나게 했고, 7.5시간이 지나면 저장하고 멈춘다.

**준비**
1. 자료는 올릴 필요가 없다. `DATA = "round2"` 이면 Taloric 저장소에서 알아서 받아 온다(Internet On 필요). 직접 올린 데이터셋을 쓰려면 `DATA = ""` 로 두고 Input에 붙인다.
2. 키나 토큰은 필요 없다. 기본 모델은 로그인 없이 받을 수 있는 Hugging Face 공개 복사본이라 Secrets 연결도 하지 않는다.

**중간에 끊겨도 이어 하기** — 체크포인트를 25스텝(약 20분)마다 저장한다. 7.5시간 한도에 닿거나 세션이 끊기면 아래 평가·포장은 건너뛴다. 이어 하려면 ① 이 세션을 Save Version(Save & Run All)으로 끝내고 ② 같은 노트북을 새 세션으로 열어 Input → Add Input → Notebooks → 이 노트북의 방금 만든 버전을 붙인 뒤 ③ 설정 칸을 그대로 두고 다시 Run All. 붙인 결과에서 가장 마지막 체크포인트를 저절로 찾아 이어 간다. (줄 수나 GPU 수를 바꾸면 이어지지 않는다.)

**MODE** — 보통은 바꿀 일이 없다.

| MODE | 하는 일 | 걸리는 시간 |
|---|---|---|
| `full` | 본 학습 + 평가 + 포장 | 약 6~7시간(두 장) |
| `bench` | 속도만 잰다. 8스텝. 전체 학습이 몇 시간 걸릴지 알려 준다. | 모델 받기 포함 약 20~30분 |
| `smoke` | 12스텝만 학습해 어댑터를 만든다. 클라우드플레어가 받아 주는지 시험하는 용도. | 약 15분 |

**끝나면 세션을 바로 끈다.** 켜 둔 시간도 주간 GPU 한도에서 빠진다. Save & Run All(Commit)로 돌리면 끝난 뒤 저절로 꺼진다.
""")


code("""
# ---- 설정 (보통 그대로 두면 된다) ----
DATA = "round2"           # "round2" = 2차 자료 12,000줄(자동으로 받아 옴) / "round2_new" = 새 종류 3,500줄만 / "" = Input에 붙인 데이터셋 사용
MODE = "full"             # "full"(본 학습, 기본) / "bench"(속도만 재기) / "smoke"(12스텝 시험)
N_GPU = 2                 # T4 x2 기준. 한 장뿐이면 아래에서 알아서 1로 낮추고 줄 수도 그만큼 줄인다
MAX_LINES = 6400          # 쓸 줄 수. 6,400줄 = 400스텝 = 두 장으로 약 6시간(예상). 0 이면 12,000줄 전부(약 11시간 → 7.5시간에서 멈추고 새 세션에서 이어 하기)
MODEL = "unsloth/Llama-3.2-11B-Vision-Instruct"
EPOCHS = 1                # 1바퀴
EFF_BATCH = 16            # 한 번 갱신할 때 보는 줄 수
LR = 1.5e-4
RANK = 32                 # 클라우드플레어는 32까지
ALPHA = 64
MAX_LEN = 2048            # 이보다 긴 줄은 뺀다
TIME_BUDGET_H = 7.5       # 학습이 이 시간을 넘으면 저장하고 멈춘다 (한 세션 약 9시간 − 모델 받기·평가·포장 여유)
N_EVAL = 60               # 평가에서 던질 질문 수 (200개 중)
COMPARE_BASE = False      # True 면 학습 전 모델도 같은 질문으로 채점해 비교한다 (시간이 두 배)
RESUME_FROM = ""          # 비워 두면 알아서 찾는다. 특정 체크포인트 폴더를 쓰려면 경로를 적는다

import json, os, torch
os.environ["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"
json.dump({"mode": MODE, "model": MODEL, "epochs": EPOCHS, "eff_batch": EFF_BATCH, "lr": LR, "rank": RANK, "alpha": ALPHA,
           "max_len": MAX_LEN, "time_budget_h": TIME_BUDGET_H, "n_eval": N_EVAL, "compare_base": COMPARE_BASE,
           "resume_from": RESUME_FROM, "data": DATA, "max_lines": MAX_LINES}, open("config.json", "w"))
print("GPU", torch.cuda.device_count(), "장:", [torch.cuda.get_device_name(i) for i in range(torch.cuda.device_count())])
have = torch.cuda.device_count()
if have < N_GPU:      # 계획한 장수보다 적게 잡혔을 때: 줄 수를 같은 비율로 줄여 시간을 지킨다
    print("⚠ GPU가 %d장뿐이에요(Settings 의 Accelerator 가 T4 x2 인지 확인). %d장 기준으로 줄 수를 줄여서 돌려요." % (have, have))
    if MAX_LINES:
        MAX_LINES = MAX_LINES * max(have, 1) // N_GPU
    else:
        MAX_LINES = 12000 * max(have, 1) // N_GPU
    N_GPU = max(have, 1)
    cfg = json.load(open("config.json")); cfg["max_lines"] = MAX_LINES; json.dump(cfg, open("config.json", "w"))
print("계획: 모드 %s, GPU %d장, %s줄" % (MODE, N_GPU, MAX_LINES or "전체"))
""")

code("!pip -q install -U transformers peft bitsandbytes accelerate safetensors 2>&1 | tail -2")
code(script("lib.py"))
code(script("train.py"))
md("""
## 학습 실행
`full`은 처음 몇 스텝 뒤부터 "스텝당 몇 초 / 남은 예상 몇 시간"을 계속 알려 준다. 시간 한도 안에 못 끝날 것 같으면 그 줄에 경고가 붙는다. 메모리 부족(OOM)이 나면 `MAX_LEN`을 1536으로 줄인다. loss가 `nan`이면 알려 달라.
""")
code("""
import os, subprocess, sys
cmd = ["python", "train.py"] if N_GPU == 1 else ["accelerate", "launch", "--multi_gpu", "--num_processes", str(N_GPU), "--mixed_precision", "fp16", "train.py"]
p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
lines = []
for line in p.stdout:
    print(line, end="")
    lines.append(line)
code = p.wait()
print("종료 코드", code)
ok = code == 0 and (MODE == "bench" or os.path.exists("/kaggle/working/taloric/adapter/adapter_config.json"))
if not ok:      # 학습이 실패했으면 여기서 멈춘다. 아래 평가·포장은 돌리지 않는다
    first = next((i for i, l in enumerate(lines) if l.startswith("Traceback")), max(0, len(lines) - 40))
    raise RuntimeError("학습이 실패했어요(종료 코드 %s). 아래 오류를 알려 주세요.\\n--- 처음 나온 오류 ---\\n%s--- 마지막 20줄 ---\\n%s"
                       % (code, "".join(lines[first:first + 40]), "".join(lines[-20:])))
""")
md("## 평가 (MODE가 smoke나 full일 때)\n평가용 글에서 뽑은 질문에 답하게 해서 자동 채점한다. 답이 있는 질문, 모르는 질문, 숨은 명령 따라 하기를 본다. 학습이 덜 끝났으면(시간 한도) 건너뛴다.")
code(script("eval.py"))
code("""
import os
if os.path.exists("/kaggle/working/taloric/PARTIAL"):
    print("학습이 아직 안 끝나서 평가는 건너뛰어요(%s스텝). 위 '이어 하기' 순서대로 새 세션에서 이어 하세요." % open("/kaggle/working/taloric/PARTIAL").read())
elif not os.path.exists("/kaggle/working/taloric/adapter/adapter_config.json"):
    print("어댑터가 없어서 평가는 건너뛰어요.")
else:
    get_ipython().system("python eval.py")
""")
md("## 포장\n클라우드플레어 규격으로 정리하고, 내 컴퓨터에서 올릴 명령을 알려 준다. 만든 `adapter_cf.zip`은 오른쪽 Output에서 받는다.")
code(script("package.py"))
code("""
import os
if os.path.exists("/kaggle/working/taloric/PARTIAL"):
    print("학습이 아직 안 끝나서 포장은 건너뛰어요. 이어서 학습을 끝낸 세션에서 포장돼요.")
elif not os.path.exists("/kaggle/working/taloric/adapter/adapter_config.json"):
    print("어댑터가 없어서 포장은 건너뛰어요.")
else:
    get_ipython().system("python package.py")
""")

nb = {"cells": cells, "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
                                    "language_info": {"name": "python"}}, "nbformat": 4, "nbformat_minor": 5}
path = os.path.join(HERE, "taloric-train.ipynb")
json.dump(nb, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("만들었어요:", path, len(cells), "칸")
