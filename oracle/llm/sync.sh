#!/bin/bash
# 모델 서버(taloric-llm) 동기화. 10분마다 타이머가 부른다.
# 저장소의 oracle/llm/active.json 이 "지금 써야 할 모델"이다. 최상위(base, lora)가 코드용 모델(포트 8793, 서비스 taloric-llm),
# "chat" 칸이 있으면 일반 대화용 모델(포트 8794, 서비스 taloric-llm-chat)이다. 둘은 코어·메모리 상한을 함께 나눠 쓴다(taloric-llm.slice).
# 바뀐 모델만 Hugging Face 공개 저장소에서 받아 그 서비스만 다시 켠다. 바뀐 게 없으면 작은 파일 하나만 받아 비교하고 끝난다.
# 실패하면 그 모델만 이전 설정으로 되돌리고, 같은 설정은 다시 시도하지 않는다. 어댑터(lora)는 GGUF 형식이어야 한다(train/kaggle/qwen_lora.py).
set -uo pipefail
DIR=${LLM_DIR:-/opt/taloric-llm}
RAW=${LLM_RAW:-https://raw.githubusercontent.com/frenchfries777mc/taloric/main/oracle/llm/active.json}
HF=${LLM_HF:-https://huggingface.co}
UNITDIR=${LLM_UNITDIR:-/etc/systemd/system}
log() { echo "[llm-sync] $*" >&2; }
mkdir -p "$DIR/models"; cd "$DIR" || exit 1

curl -fsS -m 20 "$RAW?t=$(date +%s)" -o active.new || { log "GitHub 에 닿지 않음, 다음에 다시"; exit 0; }
plan=$(python3 - <<'PY'
import json, re, sys
try:
    a = json.load(open("active.new"))
    ok = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*$")
    okf = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.gguf$")
    out = []
    for name, m in (("code", a), ("chat", a.get("chat"))):
        if not m: continue
        b = m["base"]; assert ok.match(b["repo"]) and okf.match(b["file"])
        l = m.get("lora")
        if l: assert ok.match(l["repo"]) and okf.match(l["file"]); float(l.get("scale", 1))
        ctx = int(m.get("ctx", 4096)); th = int(m.get("threads", 3))
        assert 512 <= ctx <= 16384 and 1 <= th <= 4
        out.append(name + "\t" + json.dumps({"base": b, "lora": l, "ctx": ctx, "threads": th}, sort_keys=True))
    print("\n".join(out))
except Exception as e:
    print("BAD", e); sys.exit(1)
PY
) || { log "active.json 모양이 틀려요: $plan"; exit 0; }

get() {  # repo file -> models/ 에 저장하고 경로를 출력
  local dest="models/${1//\//__}__$2"
  if [ ! -s "$dest" ]; then
    log "내려받는 중: $1/$2"
    curl -fL --retry 3 -C - -m ${LLM_DL_MAX:-3600} -o "$dest.part" "$HF/$1/resolve/main/$2" || { log "받기 실패: $1/$2 (공개 저장소인지, 파일 이름이 맞는지 확인)"; return 1; }
    mv "$dest.part" "$dest"
  fi
  echo "$dest"
}
healthy() { for _ in $(seq 1 ${LLM_TRIES:-90}); do curl -fsS -m 3 "http://127.0.0.1:$1/health" >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }

# 서비스 파일: 코드용은 setup.sh 가 깔고, 대화용과 공통 상한(slice)은 여기서 만든다(바뀐 게 있을 때만 daemon-reload)
ensure_units() {
  local ch=0
  [ -f "$UNITDIR/taloric-llm.slice" ] || { printf '[Slice]\nCPUQuota=300%%\nMemoryMax=7G\n' > "$UNITDIR/taloric-llm.slice"; ch=1; }
  if [ -f "$UNITDIR/taloric-llm.service" ] && ! grep -q '^Slice=' "$UNITDIR/taloric-llm.service"; then
    mkdir -p "$UNITDIR/taloric-llm.service.d"; printf '[Service]\nSlice=taloric-llm.slice\nCPUQuota=\nMemoryMax=\n' > "$UNITDIR/taloric-llm.service.d/slice.conf"; ch=1
  fi
  if [ -f "$UNITDIR/taloric-llm.service" ] && [ ! -f "$UNITDIR/taloric-llm-chat.service" ]; then
    sed -e 's#run.args#run.chat.args#' -e 's#^Description=.*#Description=Taloric 대화 모델 서버 (llama.cpp)#' "$UNITDIR/taloric-llm.service" > "$UNITDIR/taloric-llm-chat.service"
    mkdir -p "$UNITDIR/taloric-llm-chat.service.d"; printf '[Service]\nSlice=taloric-llm.slice\nCPUQuota=\nMemoryMax=\n' > "$UNITDIR/taloric-llm-chat.service.d/slice.conf"; ch=1
  fi
  [ $ch = 1 ] && systemctl daemon-reload
  return 0
}
ensure_units

rc=0
while IFS=$'\t' read -r name want; do
  [ -z "$name" ] && continue
  if [ "$name" = code ]; then svc=taloric-llm; port=8793; args=run.args; else svc=taloric-llm-$name; port=8794; args=run.$name.args; fi
  hash=$(printf '%s' "$want" | sha256sum | cut -c1-16)
  [ "$hash" = "$(cat .failed.$name 2>/dev/null || true)" ] && continue
  if [ "$hash" = "$(cat .applied.$name 2>/dev/null || true)" ] && systemctl is-active --quiet "$svc"; then continue; fi
  parse() { python3 -c "import json,sys; a=json.loads(sys.argv[1]); print($1)" "$want"; }
  base=$(get "$(parse 'a["base"]["repo"]')" "$(parse 'a["base"]["file"]')") || { echo "$hash" > .failed.$name; rc=1; continue; }
  lora=""; scale=1
  if [ "$(parse 'a.get("lora") is not None')" = "True" ]; then
    lora=$(get "$(parse 'a["lora"]["repo"]')" "$(parse 'a["lora"]["file"]')") || { echo "$hash" > .failed.$name; rc=1; continue; }
    scale=$(parse 'a["lora"].get("scale",1)')
  fi
  ctx=$(parse 'a.get("ctx",4096)'); th=$(parse 'a.get("threads",3)')
  [ -f "$args" ] && cp "$args" "$args.prev"
  line="-m $DIR/$base -c $ctx -t $th --parallel 1 --host 127.0.0.1 --port $port"
  [ -n "$lora" ] && line="$line --lora-scaled $DIR/$lora $scale"
  echo "$line" > "$args"
  systemctl enable "$svc" >/dev/null 2>&1 || true
  systemctl restart "$svc"
  if healthy "$port"; then
    echo "$hash" > .applied.$name; rm -f .failed.$name
    log "$name 적용 완료 $hash"
  else
    log "$name 서버가 안 떠서 되돌립니다"
    echo "$hash" > .failed.$name; rc=1
    if [ -f "$args.prev" ]; then cp "$args.prev" "$args"; systemctl restart "$svc"; healthy "$port" && log "$name 이전 설정으로 복구 확인" || log "$name 복구 후에도 응답 없음, 직접 확인 필요"
    else systemctl stop "$svc"; fi
  fi
done <<< "$plan"
# 지금 쓰는 파일과 직전 파일만 남기고 나머지는 지운다(디스크 여유가 적다)
keep=$(cat run.args run.args.prev run.chat.args run.chat.args.prev 2>/dev/null | tr ' ' '\n' | grep "^$DIR/models/" || true)
for f in models/*.gguf; do [ -e "$f" ] || continue; echo "$keep" | grep -qx "$DIR/$f" || rm -f "$f"; done
cp active.new active.applied.json
exit $rc
