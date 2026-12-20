#!/bin/bash
# 실행: bash oracle/tools/deploy.test.sh   (도구 서버 자동 배포를 가짜 systemctl·curl 로 시험: 안 바뀌면 가만히, 바뀌면 교체·재시작, 문법 오류·health 실패는 되돌림, 의존 패키지 변경은 건드리지 않음, env 권한은 그대로)
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
n=0; fail() { echo "실패: $*"; exit 1; }; ok() { n=$((n+1)); }
SRC="$T/src"; DIR="$T/opt"; BIN="$T/bin"; UNIT="$T/unit.service"; LOG="$T/ctl.log"
mkdir -p "$SRC/oracle" "$DIR" "$BIN"
cp -r "$HERE" "$SRC/oracle/tools"; rm -rf "$SRC/oracle/tools/node_modules"
(cd "$SRC" && git init -q && git add -A && git -c user.email=t@t -c user.name=t commit -qm base)
# 설치된 상태 = 저장소 코드와 같음
for f in server.js netguard.js vault.js acct-login.js check-login.js package.json package-lock.json; do cp "$HERE/$f" "$DIR/"; done
cp -r "$HERE/tools" "$HERE/sites" "$DIR/"; cp "$HERE/taloric-tools.service" "$UNIT"
printf 'PORT=8792\nORACLE_TOKEN=secret\n' > "$DIR/env"; chmod 600 "$DIR/env"
printf '#!/bin/bash\necho "systemctl $*" >> "%s"\n' "$LOG" > "$BIN/systemctl"
printf '#!/bin/bash\n[ -f "%s/health.bad" ] && exit 22\nexit 0\n' "$T" > "$BIN/curl"
chmod +x "$BIN/systemctl" "$BIN/curl"
run() { PATH="$BIN:$PATH" KB_SRC="$SRC" TOOLS_DIR="$DIR" TOOLS_UNIT="$UNIT" TOOLS_TRIES=2 bash "$HERE/deploy.sh" 2>&1; }
commit() { (cd "$SRC" && git add -A && git -c user.email=t@t -c user.name=t commit -qm "$1"); }

# 서버 바로 옆의 코드 파일(시험 파일 빼고)은 모두 배포·설치 목록에 있어야 한다(빠지면 새 파일을 부르는 도구가 서버째 죽는다: check-login.js 때 겪음)
for f in "$HERE"/*.js; do b=$(basename "$f"); case "$b" in *.test.*) continue;; esac
  grep -q "^FILES=.*\b$b\b" "$HERE/deploy.sh" || fail "deploy.sh FILES 에 $b 가 없음"; grep -q "HERE/$b" "$HERE/setup.sh" || fail "setup.sh 에 $b 가 없음"; ok; done
: > "$LOG"; run >/dev/null
[ ! -s "$LOG" ] || fail "안 바뀌었는데 재시작함"; ok
[ -f "$DIR/.deployed" ] || fail ".deployed 없음"; ok

echo "// 바뀜" >> "$SRC/oracle/tools/tools/ping.js"; commit c1
: > "$LOG"; out=$(run); grep -q "restart taloric-tools" "$LOG" || fail "재시작 안 함: $out"; ok
cmp -s "$SRC/oracle/tools/tools/ping.js" "$DIR/tools/ping.js" || fail "코드 교체 안 됨"; ok
[ "$(stat -c %a "$DIR/env")" = 600 ] || fail "env 권한이 바뀜"; ok
echo "$out" | grep -q "배포 완료" || fail "완료 글 없음: $out"; ok
# 서버에 아직 없는 새 파일(FILES 에는 있음)이 있어도 백업에서 멈추지 않고 배포된다(check-login.js 때 매분 멈췄다)
rm -f "$DIR/check-login.js"; echo "// 새 파일 시험" >> "$SRC/oracle/tools/tools/ping.js"; commit c1b
out=$(run); [ -f "$DIR/check-login.js" ] || fail "새 파일이 서버에 안 들어감: $out"; ok
echo "$out" | grep -q "배포 완료" || fail "새 파일 배포 완료 글 없음: $out"; ok

# 새 도구 파일 추가와 지운 파일 반영
cp "$SRC/oracle/tools/tools/ping.js" "$SRC/oracle/tools/tools/extra.js"; commit c2; run >/dev/null
[ -f "$DIR/tools/extra.js" ] || fail "새 도구 파일이 안 올라감"; ok
git -C "$SRC" rm -q oracle/tools/tools/extra.js; commit c3; run >/dev/null
[ ! -f "$DIR/tools/extra.js" ] || fail "지운 도구 파일이 남음"; ok

# 서비스 파일이 바뀌면 같이 바꾸고 daemon-reload
echo "# 바뀜" >> "$SRC/oracle/tools/taloric-tools.service"; commit c4; : > "$LOG"; run >/dev/null
grep -q "daemon-reload" "$LOG" && cmp -s "$SRC/oracle/tools/taloric-tools.service" "$UNIT" || fail "서비스 파일 갱신 안 됨"; ok

# 문법 오류는 그대로 두고 기록
echo "export default (" >> "$SRC/oracle/tools/tools/ping.js"; commit c5; before=$(cat "$DIR/tools/ping.js"); : > "$LOG"; out=$(run)
[ ! -s "$LOG" ] && [ "$(cat "$DIR/tools/ping.js")" = "$before" ] && [ -f "$DIR/.failed" ] || fail "문법 오류인데 배포함: $out"; ok
: > "$LOG"; run >/dev/null; [ ! -s "$LOG" ] || fail "실패한 커밋을 다시 시도함"; ok
# 다음 커밋이 오면 다시 시도(고친 코드)
git -C "$SRC" checkout -q HEAD~1 -- oracle/tools/tools/ping.js; echo "// 고침" >> "$SRC/oracle/tools/tools/ping.js"; commit c6; : > "$LOG"; run >/dev/null
grep -q "restart" "$LOG" && [ ! -f "$DIR/.failed" ] || fail "다음 커밋에서 다시 배포되지 않음"; ok

# health 실패 → 이전 코드로 복구
echo "// 또 바뀜" >> "$SRC/oracle/tools/tools/ping.js"; commit c7; prev=$(cat "$DIR/tools/ping.js"); touch "$T/health.bad"; : > "$LOG"; out=$(run)
[ "$(cat "$DIR/tools/ping.js")" = "$prev" ] && [ "$(grep -c 'restart taloric-tools' "$LOG")" = 2 ] && [ -f "$DIR/.failed" ] || fail "health 실패 때 되돌리지 못함: $out"; ok
rm -f "$T/health.bad"; [ "$(stat -c %a "$DIR/env")" = 600 ] || fail "되돌린 뒤 env 권한이 바뀜"; ok

# 의존 패키지가 바뀌면 건드리지 않는다
echo '{ "name": "x" }' > "$SRC/oracle/tools/package.json"; commit c8; before=$(cat "$DIR/server.js"); : > "$LOG"; out=$(run)
[ ! -s "$LOG" ] && echo "$out" | grep -q "setup.sh" || fail "package.json 이 바뀌었는데 배포함: $out"; ok
# 도구 서버를 안 깐 서버에서는 아무 일도 안 한다
mv "$DIR" "$DIR.gone"; out=$(run); [ -z "$out" ] || fail "안 깐 서버에서 뭔가 함"; ok
# 서고는 깔려 있고 도구 서버만 없으면 처음 설치를 한 번 시작한다(같은 커밋으로는 다시 안 함)
printf '#!/bin/bash\necho "$@" > "%s/ran"\n' "$T" > "$T/runstub"; chmod +x "$T/runstub"; : > "$T/kb.env"
srun() { PATH="$BIN:$PATH" KB_SRC="$SRC" TOOLS_DIR="$DIR" TOOLS_UNIT="$UNIT" TOOLS_KB_ENV="$T/kb.env" TOOLS_SETUP_MARK="$T/mark" TOOLS_SETUP_LOG="$T/slog" TOOLS_SETUP_RUN="$T/runstub" bash "$HERE/deploy.sh" 2>&1; }
out=$(srun); sleep 1; echo "$out" | grep -q "처음 설치" && [ -f "$T/ran" ] && grep -q "setup.sh" "$T/ran" || fail "처음 설치를 시작 안 함: $out"; ok
rm -f "$T/ran"; out=$(srun); sleep 1; [ ! -f "$T/ran" ] || fail "같은 커밋으로 또 설치함"; ok
# 실제 서버처럼 systemd-run 이 있으면 타이머 서비스 밖의 일회용 서비스로 설치를 돌린다(타이머 서비스가 끝날 때 같이 죽지 않게)
printf '#!/bin/bash\necho "systemd-run $*" >> "%s/sr.log"\n' "$T" > "$BIN/systemd-run"; chmod +x "$BIN/systemd-run"
echo "// 또 바뀜" >> "$SRC/oracle/tools/tools/ping.js"; commit c9; rm -f "$T/sr.log"
out=$(PATH="$BIN:$PATH" KB_SRC="$SRC" TOOLS_DIR="$DIR" TOOLS_UNIT="$UNIT" TOOLS_KB_ENV="$T/kb.env" TOOLS_SETUP_MARK="$T/mark" TOOLS_SETUP_LOG="$T/slog" bash "$HERE/deploy.sh" 2>&1)
grep -q "unit=taloric-tools-setup" "$T/sr.log" 2>/dev/null && grep -q "setup.sh" "$T/sr.log" || fail "systemd-run 으로 설치를 안 돌림: $out"; ok
# 폴더는 있는데 서비스 파일이 없으면(설치가 중간에 끊김) 다시 설치한다
mkdir -p "$DIR"; rm -f "$UNIT"; echo "// 또또" >> "$SRC/oracle/tools/tools/ping.js"; commit c10; rm -f "$T/sr.log"
PATH="$BIN:$PATH" KB_SRC="$SRC" TOOLS_DIR="$DIR" TOOLS_UNIT="$UNIT" TOOLS_KB_ENV="$T/kb.env" TOOLS_SETUP_MARK="$T/mark" TOOLS_SETUP_LOG="$T/slog" bash "$HERE/deploy.sh" >/dev/null 2>&1
grep -q "setup.sh" "$T/sr.log" 2>/dev/null || fail "끊긴 설치를 다시 안 함"; ok
echo "deploy.test.sh: $n 검사 통과"
