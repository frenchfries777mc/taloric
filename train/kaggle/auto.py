"""Kaggle 에서 처음부터 끝까지 한 번에 돌리는 학습 스크립트. 사람이 손대지 않는다.
Worker(loratrain.js)가 올리는 아주 짧은 노트북이 이 저장소를 받아 `python train/kaggle/auto.py job.json` 으로 부른다.

하는 일 (위에서 아래로, 하나라도 실패하면 어느 단계인지 report.json 에 적고 멈춘다):
  1) 도구 설치  2) 위키 글 받기(공개 주소)  3) 학습자료 만들기와 검사(train/gen.js, check.js)  4) 학습(train.py)
  5) 평가(eval.py, mode=full 일 때만)  6) 클라우드플레어 규격으로 포장(package.py)  7) 이름표 모양 변형 만들기(variants.py)
결과는 /kaggle/working/out/ 에만 남긴다: report.json 과 <변형 번호>/adapter_model.safetensors, adapter_config.json.

job.json: {"mode": "smoke"|"full", "round": 2, "variants": ["t1", ...], "n_eval": 60, "time_budget_h": 11, "hub_base": "https://.../wiki"}
  smoke = 12스텝만 학습(어댑터 모양이 클라우드플레어에서 되는지 먼저 보는 용도), full = 본 학습."""
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", ".."))
WORK = "/kaggle/working" if os.path.isdir("/kaggle/working") else os.getcwd()
OUT = os.path.join(WORK, "out")
TRAIN_OUT = os.path.join(WORK, "taloric")          # train.py / package.py 가 쓰는 폴더(/kaggle/working/taloric)
DATA = os.path.join(WORK, "data")
HUB = os.path.join(WORK, "hub")
LANGS = ["en", "ja", "es", "fr", "de"]
DEFAULT_HUB = "https://frenchfries777mc.github.io/hub/wiki"
report = {"steps": [], "ok": False}
T0 = time.time()


def say(*a):
    print(*a, flush=True)


def save_report():
    os.makedirs(OUT, exist_ok=True)
    report["seconds"] = int(time.time() - T0)
    json.dump(report, open(os.path.join(OUT, "report.json"), "w"), ensure_ascii=False, indent=1)


def step(name):
    say("\n==== %s ====" % name)
    report["steps"].append(name)
    report["step"] = name


def run(cmd, cwd=None, env=None, tail=40):
    """명령을 돌리며 출력을 그대로 보여 준다. 실패하면 마지막 줄들을 담아 예외를 던진다."""
    p = subprocess.Popen(cmd, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    last = []
    for line in p.stdout:
        print(line, end="", flush=True)
        last.append(line)
        last = last[-tail:]
    code = p.wait()
    if code != 0:
        raise RuntimeError("명령이 실패했어요(종료 코드 %d): %s\n%s" % (code, " ".join(cmd[:4]), "".join(last[-12:])))


def fetch(url, dest, tries=4):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    err = None
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "taloric-train"}), timeout=60) as r:
                data = r.read()
            json.loads(data.decode("utf-8"))      # 글이 아니라 오류 화면을 받았는지 거른다
            open(dest, "wb").write(data)
            return len(data)
        except Exception as e:
            err = e
            time.sleep(2 * (i + 1))
    raise RuntimeError("위키 글을 받지 못했어요: %s (%s)" % (url, err))


def ensure_node():
    if shutil.which("node"):
        return
    run([sys.executable, "-m", "pip", "install", "-q", "nodejs-wheel-binaries"])
    if shutil.which("node"):
        return
    run(["bash", "-c", "apt-get update -qq && apt-get install -y -qq nodejs"])
    if not shutil.which("node"):
        raise RuntimeError("node 를 설치하지 못했어요")


def count_lines(p):
    return sum(1 for _ in open(p, encoding="utf-8")) if os.path.exists(p) else 0


def main(job):
    mode = job.get("mode", "smoke")
    assert mode in ("smoke", "full"), "mode 는 smoke 나 full"
    report["job"] = {k: job.get(k) for k in ("mode", "round", "variants", "n_eval", "time_budget_h")}
    try:
        report["commit"] = subprocess.check_output(["git", "-C", REPO, "rev-parse", "HEAD"], text=True).strip()
    except Exception:
        report["commit"] = ""

    step("1 도구 설치")
    run([sys.executable, "-m", "pip", "install", "-q", "-U", "transformers", "peft", "bitsandbytes", "accelerate", "safetensors"])
    ensure_node()

    step("2 위키 글 받기")
    base = (job.get("hub_base") or DEFAULT_HUB).rstrip("/")
    sizes = {"pages.json": fetch(base + "/pages.json", os.path.join(HUB, "wiki", "pages.json"))}
    for l in LANGS:
        sizes[l + ".json"] = fetch("%s/tr/%s.json" % (base, l), os.path.join(HUB, "wiki", "tr", l + ".json"))
    report["wiki_bytes"] = sizes

    step("3 학습자료 만들기와 검사")
    env = dict(os.environ, ROUND=str(job.get("round", 2)))
    run(["node", os.path.join(REPO, "train", "gen.js"), HUB, DATA], env=env)
    run(["node", os.path.join(REPO, "train", "check.js"), DATA], env=env)
    report["data"] = {"train": count_lines(os.path.join(DATA, "train.jsonl")), "eval": count_lines(os.path.join(DATA, "eval.jsonl"))}
    assert report["data"]["train"] > 1000, "학습자료가 너무 적어요: %s" % report["data"]

    cfg = {"mode": mode, "model": job.get("model", "unsloth/Llama-3.2-11B-Vision-Instruct"), "epochs": job.get("epochs", 1), "eff_batch": 16, "lr": 1.5e-4,
           "rank": 32, "alpha": 64, "max_len": 2048, "time_budget_h": job.get("time_budget_h", 11), "n_eval": job.get("n_eval", 60), "compare_base": False,
           "resume_from": "", "data_dir": DATA}
    json.dump(cfg, open(os.path.join(HERE, "config.json"), "w"))
    env = dict(os.environ, PYTORCH_CUDA_ALLOC_CONF="expandable_segments:True")

    step("4 학습(%s)" % mode)
    import torch
    n_gpu = max(1, torch.cuda.device_count())
    report["gpus"] = [torch.cuda.get_device_name(i) for i in range(torch.cuda.device_count())]
    say("GPU", n_gpu, "장:", report["gpus"])
    cmd = [sys.executable, "train.py"] if n_gpu == 1 else ["accelerate", "launch", "--multi_gpu", "--num_processes", str(n_gpu), "--mixed_precision", "fp16", "train.py"]
    run(cmd, cwd=HERE, env=env)
    stats = os.path.join(TRAIN_OUT, "train_stats.json")
    report["train"] = json.load(open(stats)) if os.path.exists(stats) else {}

    if mode == "full":
        step("5 평가")
        try:
            run([sys.executable, "eval.py"], cwd=HERE, env=env)
            ev = json.load(open(os.path.join(TRAIN_OUT, "eval_report.json")))
            m = ev.get("학습한 모델") or {}
            report["eval"] = {"pass": m.get("pass"), "total": m.get("total"), "by_type": m.get("by_type")}
        except Exception as e:      # 평가가 안 돼도 어댑터는 살린다. 켜도 되는지는 Worker 가 점수가 없다고 보고 정한다
            report["eval"] = {"error": str(e)[-400:]}

    step("6 클라우드플레어 규격으로 포장")
    run([sys.executable, "package.py"], cwd=HERE, env=env)

    step("7 이름표 모양 변형")
    sys.path.insert(0, HERE)
    import variants
    res = variants.write_variants(os.path.join(TRAIN_OUT, "adapter_cf"), OUT, job.get("variants") or None)
    report["variants"], report["adapter"] = res["variants"], res["info"]
    assert res["variants"], "만든 변형이 없어요"
    report["ok"] = True


if __name__ == "__main__":
    job = json.load(open(sys.argv[1] if len(sys.argv) > 1 else "job.json"))
    code = 0
    try:
        main(job)
    except BaseException as e:      # 어느 단계에서 왜 멈췄는지 남긴다
        report["error"] = str(e)[-1500:]
        say("\n실패:", report["error"])
        code = 1
    save_report()
    if code == 0:       # 큰 폴더는 치운다(내려받는 결과에는 out/ 만 남긴다)
        for p in (TRAIN_OUT, DATA, HUB):
            shutil.rmtree(p, ignore_errors=True)
    sys.exit(code)
