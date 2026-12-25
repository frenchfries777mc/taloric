#!/bin/bash
# 코딩 모델 서버(taloric-llm) 동기화. 10분마다 타이머가 부른다.
# 저장소의 oracle/llm/active.json 이 "지금 써야 할 모델"이다. 바뀌었으면 Hugging Face 공개 저장소에서 받아 서버를 다시 켠다.
# 바뀐 게 없으면 작은 파일 하나만 받아 비교하고 끝난다. 실패하면 이전 설정으로 되돌리고, 같은 설정은 다시 시도하지 않는다.
# 어댑터(lora)는 GGUF 형식이어야 한다(train/kaggle/qwen_lora.py 가 그렇게 만들어 올린다).
set -uo pipefail
DIR=${LLM_DIR:-/opt/taloric-llm}
RAW=${LLM_RAW:-https://raw.githubusercontent.com/frenchfries777mc/taloric/main/oracle/llm/active.json}
HF=${LLM_HF:-https://huggingface.co}
SVC=${LLM_SVC:-taloric-llm}
log() { echo "[llm-sync] $*" >&2; }
healthy() { for _ in $(seq 1 ${LLM_TRIES:-90}); do curl -fsS -m 3 "http://127.0.0.1:8793/health" >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
mkdir -p "$DIR/models"; cd "$DIR" || exit 1

curl -fsS -m 20 "$RAW?t=$(date +%s)" -o active.new || { log "GitHub 에 닿지 않음, 다음에 다시"; exit 0; }
want=$(python3 - <<'PY'
import json, re, sys
try:
    a = json.load(open("active.new"))
    ok = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*$")
    okf = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.gguf$")
    b = a["base"]; assert ok.match(b["repo"]) and okf.match(b["file"])
    l = a.get("lora")
    if l: assert ok.match(l["repo"]) and okf.match(l["file"]); float(l.get("scale", 1))
    ctx = int(a.get("ctx", 4096)); th = int(a.get("threads", 3))
    assert 512 <= ctx <= 16384 and 1 <= th <= 4
    print(json.dumps(a, sort_keys=True))
except Exception as e:
    print("BAD", e); sys.exit(1)
PY
) || { log "active.json 모양이 틀려요: $want"; exit 0; }
hash=$(printf '%s' "$want" | sha256sum | cut -c1-16)
[ "$hash" = "$(cat .failed 2>/dev/null || true)" ] && exit 0
if [ "$hash" = "$(cat .applied 2>/dev/null || true)" ] && systemctl is-active --quiet "$SVC"; then exit 0; fi

get() {  # repo file -> models/ 에 저장하고 경로를 출력
  local dest="models/${1//\//__}__$2"
  if [ ! -s "$dest" ]; then
    log "내려받는 중: $1/$2"
    curl -fL --retry 3 -C - -m ${LLM_DL_MAX:-3600} -o "$dest.part" "$HF/$1/resolve/main/$2" || { log "받기 실패: $1/$2 (공개 저장소인지, 파일 이름이 맞는지 확인)"; return 1; }
    mv "$dest.part" "$dest"
  fi
  echo "$dest"
}
parse() { python3 -c "import json,sys; a=json.loads(sys.argv[1]); print($1)" "$want"; }
base=$(get "$(parse 'a["base"]["repo"]')" "$(parse 'a["base"]["file"]')") || { echo "$hash" > .failed; exit 1; }
lora=""; scale=1
if [ "$(parse 'a.get("lora") is not None')" = "True" ]; then
  lora=$(get "$(parse 'a["lora"]["repo"]')" "$(parse 'a["lora"]["file"]')") || { echo "$hash" > .failed; exit 1; }
  scale=$(parse 'a["lora"].get("scale",1)')
fi
ctx=$(parse 'a.get("ctx",4096)'); th=$(parse 'a.get("threads",3)')

[ -f run.args ] && cp run.args run.args.prev
args="-m $DIR/$base -c $ctx -t $th --parallel 1 --host 127.0.0.1 --port 8793"
[ -n "$lora" ] && args="$args --lora-scaled $DIR/$lora $scale"
echo "$args" > run.args
systemctl restart "$SVC"
if healthy; then
  echo "$hash" > .applied; rm -f .failed
  cp active.new active.applied.json
  # 지금 쓰는 파일과 직전 파일만 남기고 나머지는 지운다(디스크 여유가 적다)
  keep=$(for f in $(cat run.args run.args.prev 2>/dev/null); do case "$f" in "$DIR"/models/*) echo "$f";; esac; done)
  for f in models/*.gguf; do echo "$keep" | grep -qx "$DIR/$f" || rm -f "$f"; done
  log "적용 완료 $hash"
else
  log "서버가 안 떠서 되돌립니다"
  echo "$hash" > .failed
  [ -f run.args.prev ] && { cp run.args.prev run.args; systemctl restart "$SVC"; healthy && log "이전 설정으로 복구 확인" || log "복구 후에도 응답 없음, 직접 확인 필요"; }
  exit 1
fi
