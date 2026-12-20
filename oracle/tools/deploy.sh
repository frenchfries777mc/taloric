#!/bin/bash
# Oracle 도구 서버(taloric-tools) 자동 배포. 서고 배포(oracle/knowledge/deploy.sh)가 같은 1분 타이머 안에서 먼저 이 파일을 부른다(오너가 할 일 없음).
# 바뀐 게 없으면 아무것도 안 한다. 바뀌었으면: 문법 검사 → 이전 코드 보관 → 교체 → (서비스 파일이 바뀌었으면 함께) → 재시작 → /health 확인.
# 확인이 안 되면 이전 코드로 되돌리고, 그 커밋은 다음 커밋이 올 때까지 다시 시도하지 않는다.
# 의존 패키지(package.json)가 바뀐 커밋은 크롬 다운로드가 필요할 수 있어 건드리지 않는다(setup.sh 를 다시 실행해야 한다고 기록만 남긴다).
set -uo pipefail
DIR=${TOOLS_DIR:-/opt/taloric-tools}
SRC=${KB_SRC:-/opt/taloric-kb-src}
APP="$SRC/oracle/tools"
SVC=${TOOLS_SVC:-taloric-tools}
UNIT=${TOOLS_UNIT:-/etc/systemd/system/$SVC.service}
[ -d "$APP" ] || exit 0
# 도구 서버를 아직 안 깔았으면(서고는 깔려 있을 때) 한 번 알아서 깐다. 크롬 내려받기가 몇 분 걸려서 이 타이머와 따로 백그라운드로 돌리고, 같은 커밋으로는 한 번만 시도한다.
if [ ! -d "$DIR" ] || [ ! -f "$UNIT" ]; then   # 폴더만 있고 서비스 파일이 없으면 설치가 중간에 끊긴 것
  KBENV=${TOOLS_KB_ENV:-/opt/taloric-kb/env}; MARK=${TOOLS_SETUP_MARK:-/var/lib/taloric-tools-setup.tried}; SLOG=${TOOLS_SETUP_LOG:-/var/log/taloric-tools-setup.log}
  [ -f "$KBENV" ] && [ -f "$APP/setup.sh" ] || exit 0
  cur=$(git -C "$SRC" rev-parse HEAD) || exit 0
  [ "$cur" = "$(cat "$MARK" 2>/dev/null || true)" ] && exit 0
  echo "$cur" > "$MARK"
  echo "[tools-deploy] 도구 서버가 없어서 처음 설치를 시작해요(기록: $SLOG)"
  # 이 타이머 서비스가 끝나면 systemd 가 같은 묶음의 프로세스를 모두 죽인다(setsid 로도 못 빠져나감). 그래서 별도 일회용 서비스(systemd-run)로 돌린다.
  if [ -z "${TOOLS_SETUP_RUN:-}" ] && command -v systemd-run >/dev/null 2>&1; then
    systemctl reset-failed taloric-tools-setup 2>/dev/null || true
    systemd-run --quiet --no-block --unit=taloric-tools-setup -p StandardOutput=append:"$SLOG" -p StandardError=append:"$SLOG" -p TimeoutStartSec=infinity bash "$APP/setup.sh" || echo "[tools-deploy] systemd-run 실패"
  else
    ( flock -n 9 || exit 0; setsid ${TOOLS_SETUP_RUN:-bash} "$APP/setup.sh" > "$SLOG" 2>&1 9>&- & ) 9>"${MARK}.lock"
  fi
  exit 0
fi
PORT=$(grep -s '^PORT=' "$DIR/env" | cut -d= -f2); PORT=${PORT:-8792}
log() { echo "[tools-deploy] $*"; }
healthy() { for _ in $(seq 1 ${TOOLS_TRIES:-15}); do curl -fsS -m 3 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }

new=$(git -C "$SRC" rev-parse HEAD) || exit 0
[ "$new" = "$(cat "$DIR/.failed" 2>/dev/null || true)" ] && exit 0

FILES="server.js netguard.js vault.js acct-login.js check-login.js"
code=0; unit=0
for f in $FILES; do cmp -s "$APP/$f" "$DIR/$f" || code=1; done
for d in tools sites; do
  [ "$(cd "$APP/$d" && ls *.js 2>/dev/null | sort | tr '\n' ' ')" = "$(cd "$DIR/$d" 2>/dev/null && ls *.js 2>/dev/null | sort | tr '\n' ' ')" ] || code=1
  for f in "$APP/$d"/*.js; do cmp -s "$f" "$DIR/$d/$(basename "$f")" || code=1; done
done
[ -f "$APP/taloric-tools.service" ] && { cmp -s "$APP/taloric-tools.service" "$UNIT" || unit=1; }
if [ $code = 0 ] && [ $unit = 0 ]; then echo "$new" > "$DIR/.deployed"; exit 0; fi
for f in package.json package-lock.json; do
  cmp -s "$APP/$f" "$DIR/$f" || { log "$f 가 바뀌어서 자동 배포를 하지 않아요. sudo bash oracle/tools/setup.sh 를 다시 실행해야 해요."; echo "$new" > "$DIR/.failed"; exit 0; }
done

log "배포 시작 ${new:0:7} (코드 $code, 서비스 파일 $unit)"
for f in $FILES; do node --check "$APP/$f" || { log "문법 오류($f), 중단. 서버는 그대로."; echo "$new" > "$DIR/.failed"; exit 1; }; done
for f in "$APP"/tools/*.js "$APP"/sites/*.js; do node --check "$f" || { log "문법 오류($f), 중단. 서버는 그대로."; echo "$new" > "$DIR/.failed"; exit 1; }; done

HAVE=$(for f in $FILES; do [ -f "$DIR/$f" ] && echo "$f"; done | tr '\n' ' ')   # 이번에 새로 생긴 파일은 서버에 아직 없다(없는 파일을 tar 에 주면 백업이 실패해 배포가 매분 멈춘다)
rm -f "$DIR/prev.tgz"; (cd "$DIR" && tar czf prev.tgz $HAVE tools sites) || { log "이전 코드를 보관하지 못해 중단"; exit 1; }
[ -f "$UNIT" ] && cp -p "$UNIT" "$DIR/prev.service"
perms() { chown -R root:root "$DIR/tools" "$DIR/sites" $(for f in $FILES; do echo "$DIR/$f"; done) 2>/dev/null; chmod -R a+rX "$DIR/tools" "$DIR/sites" $(for f in $FILES; do echo "$DIR/$f"; done) 2>/dev/null; }   # env(비밀 값)는 건드리지 않는다
rollback() {
  log "되돌립니다: $1"
  (cd "$DIR" && rm -rf tools sites && tar xzf prev.tgz) 
  [ -f "$DIR/prev.service" ] && cp -p "$DIR/prev.service" "$UNIT" && systemctl daemon-reload
  perms
  systemctl restart "$SVC"
  healthy && log "이전 버전으로 복구 확인" || log "복구 후에도 /health 응답 없음, 직접 확인 필요"
  echo "$new" > "$DIR/.failed"; exit 1
}
install -d -m 755 "$DIR/tools" "$DIR/sites"
for f in $FILES; do cp "$APP/$f" "$DIR/$f"; done
rm -f "$DIR"/tools/*.js "$DIR"/sites/*.js
cp "$APP"/tools/*.js "$DIR/tools/"; cp "$APP"/sites/*.js "$DIR/sites/"
perms
if [ $unit = 1 ]; then install -m 644 "$APP/taloric-tools.service" "$UNIT"; systemctl daemon-reload; fi
systemctl restart "$SVC"
healthy || rollback "/health 응답 없음"
echo "$new" > "$DIR/.deployed"; rm -f "$DIR/.failed"
log "배포 완료 ${new:0:7}"
