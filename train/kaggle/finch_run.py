"""Finch(LoRA) 학습을 GitHub Actions 에서 Kaggle 공개 API(kaggle CLI)로 처음부터 끝까지 돌린다. 사람이 손대지 않는다.
.github/workflows/finch-train.yml 이 부른다:  python train/kaggle/finch_run.py train/finch/job.json

하는 일: 1) 노트북 제출(qwen_lora.py, upload=false)  2) 끝날 때까지 기다림  3) adapter.gguf 내려받기·검사
         4) Hugging Face 공개 저장소에 올리기(파일 이름에 시각을 붙여 매번 새 이름)  5) oracle/llm/active.json 의 lora 칸 갱신
필요한 비밀값(GitHub Actions): KAGGLE_USERNAME, KAGGLE_KEY, HF_TOKEN. HF 토큰이 Kaggle 쪽에는 필요 없다.
종료 코드: 0 성공, 1 실패, 75 기다리다 시간 초과(--resume 으로 다시 이어 받기)."""
import argparse
import glob
import json
import os
import re
import subprocess
import sys
import time

SLUG = "taloric-finch-train"
REPO = "https://github.com/frenchfries777mc/taloric"
SLOTS = {"code": None, "chat": "chat"}     # active.json 에서 어댑터가 들어갈 칸: 최상위(코드용) / chat(대화용)


def say(*a):
    print(*a, flush=True)


def kaggle(*args, check=True):
    p = subprocess.run(["kaggle", *args], capture_output=True, text=True)
    if check and p.returncode != 0:
        raise RuntimeError("kaggle %s 실패(%d): %s" % (" ".join(args[:2]), p.returncode, (p.stdout + p.stderr)[-600:]))
    return p.stdout + p.stderr


def notebook(kjob):
    def code(s):
        ls = s.split("\n")
        return {"cell_type": "code", "execution_count": None, "metadata": {}, "outputs": [], "source": [l + "\n" for l in ls[:-1]] + [ls[-1]]}
    return {"cells": [code("import json\nopen('job.json', 'w').write(%s)" % repr(json.dumps(kjob))),
                      code("!git clone --depth 1 %s repo" % REPO),
                      code("!python repo/train/kaggle/qwen_lora.py job.json")],
            "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"}, "language_info": {"name": "python"}},
            "nbformat": 4, "nbformat_minor": 5}


def push(user, job, workdir):
    os.makedirs(workdir, exist_ok=True)
    kjob = {k: v for k, v in job.items() if k != "hf_repo"}
    kjob["upload"] = False
    with open(os.path.join(workdir, "finch.ipynb"), "w") as f:
        json.dump(notebook(kjob), f)
    meta = {"id": "%s/%s" % (user, SLUG), "title": "taloric finch train", "code_file": "finch.ipynb", "language": "python", "kernel_type": "notebook",
               "is_private": "true", "enable_gpu": "true", "enable_internet": "true", "dataset_sources": [], "competition_sources": [], "kernel_sources": [], "model_sources": []}
    with open(os.path.join(workdir, "kernel-metadata.json"), "w") as f:
        json.dump(meta, f)
    say(kaggle("kernels", "push", "-p", workdir).strip())


def state_of(text):
    t = text.lower()
    for key, name in (("complete", "complete"), ("error", "error"), ("cancel", "error"), ("fail", "error"), ("queue", "queued"), ("run", "running")):
        if key in t:
            return name
    return "unknown"


def wait(user, max_min, poll=60, min_wait=0, sleep=None, clock=None):
    """끝날 때까지 기다린다. 방금 제출했으면 지난 실행의 COMPLETE 를 잘못 읽지 않도록 min_wait 초 안의 COMPLETE 는 믿지 않는다(실행이 queued/running 으로 바뀐 걸 한 번 봤으면 바로 믿는다)."""
    sleep, clock = sleep or time.sleep, clock or time.time
    t0, seen, moved = clock(), None, False
    while True:
        st = state_of(kaggle("kernels", "status", "%s/%s" % (user, SLUG), check=False))
        if st != seen:
            say("[%d분] Kaggle 상태: %s" % ((clock() - t0) // 60, st))
            seen = st
        moved = moved or st in ("queued", "running")
        if st == "error" and (moved or clock() - t0 >= min_wait):
            return "error"
        if st == "complete" and (moved or clock() - t0 >= min_wait):
            return "complete"
        if clock() - t0 > max_min * 60:
            return "timeout"
        sleep(poll)


def fetch_adapter(user, outdir):
    os.makedirs(outdir, exist_ok=True)
    say(kaggle("kernels", "output", "%s/%s" % (user, SLUG), "-p", outdir, check=False).strip()[-400:])
    hits = glob.glob(os.path.join(outdir, "**", "adapter.gguf"), recursive=True)
    if not hits:
        logs = glob.glob(os.path.join(outdir, "*.log"))
        tail = open(logs[0], encoding="utf-8", errors="replace").read()[-1500:] if logs else ""
        raise RuntimeError("결과에 adapter.gguf 가 없어요. 로그 끝:\n" + tail)
    path = hits[0]
    if os.path.getsize(path) < (1 << 20) or open(path, "rb").read(4) != b"GGUF":
        raise RuntimeError("adapter.gguf 가 GGUF 파일이 아니거나 너무 작아요(%d바이트)" % os.path.getsize(path))
    return path


def upload(path, repo, name):
    from huggingface_hub import HfApi
    api = HfApi(token=os.environ["HF_TOKEN"])
    api.create_repo(repo, repo_type="model", private=False, exist_ok=True)
    api.upload_file(path_or_fileobj=path, path_in_repo=name, repo_id=repo)


def set_lora(active_path, target, repo, name):
    with open(active_path, encoding="utf-8") as f:
        a = json.load(f)
    entry = {"repo": repo, "file": name, "scale": 1}
    slot = SLOTS[target]
    (a if slot is None else a[slot])["lora"] = entry
    with open(active_path, "w", encoding="utf-8") as f:
        f.write(json.dumps(a, indent=2, ensure_ascii=False) + "\n")
    return entry


def check_job(job):
    target = job.get("target", "code")
    if target not in SLOTS:
        raise RuntimeError("target 은 code 나 chat 이어야 해요: %r" % target)
    if not (job.get("data_url") or job.get("data_file")):
        raise RuntimeError("학습 자료가 정해지지 않았어요: train/finch/job.json 의 data_url 에 자료 주소를 적어 주세요")
    if not re.match(r"^[\w.-]+/[\w.-]+$", job.get("hf_repo", "")):
        raise RuntimeError("hf_repo 는 아이디/이름 모양이어야 해요: %r" % job.get("hf_repo"))
    return target


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("job")
    ap.add_argument("--resume", action="store_true", help="새로 제출하지 않고 이미 돌고 있는(또는 끝난) 실행을 이어서 기다린다")
    ap.add_argument("--max-minutes", type=int, default=330)
    ap.add_argument("--work", default="finch-work")
    ap.add_argument("--active", default="oracle/llm/active.json")
    args = ap.parse_args(argv)
    with open(args.job, encoding="utf-8") as f:
        job = json.load(f)
    target = check_job(job)
    missing = [k for k in ("KAGGLE_USERNAME", "KAGGLE_KEY", "HF_TOKEN") if not os.environ.get(k)]
    if missing:
        raise RuntimeError("GitHub 비밀값이 없어요: " + ", ".join(missing))
    user = os.environ["KAGGLE_USERNAME"]
    if not args.resume:
        push(user, job, os.path.join(args.work, "kernel"))
    res = wait(user, args.max_minutes, min_wait=0 if args.resume else 150)
    if res == "timeout":
        say("시간이 다 됐어요. Kaggle 에서는 계속 돌고 있을 수 있어요: 워크플로를 resume 으로 다시 돌리면 이어서 기다려요")
        return 75
    if res == "error":
        kaggle("kernels", "output", "%s/%s" % (user, SLUG), "-p", os.path.join(args.work, "out"), check=False)
        logs = glob.glob(os.path.join(args.work, "out", "*.log"))
        raise RuntimeError("Kaggle 실행이 실패했어요. 로그 끝:\n" + (open(logs[0], encoding="utf-8", errors="replace").read()[-1500:] if logs else "(로그 없음)"))
    path = fetch_adapter(user, os.path.join(args.work, "out"))
    name = "adapter-%s.gguf" % time.strftime("%Y%m%d-%H%M", time.gmtime())
    upload(path, job["hf_repo"], name)
    entry = set_lora(args.active, target, job["hf_repo"], name)
    say("올렸어요 → active.json %s: %s" % (target, json.dumps(entry, ensure_ascii=False)))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:
        say("실패:", e)
        sys.exit(1)
