#!/bin/bash
# 서고 검색 서버 자동 배포. taloric-kb-deploy(타이머, 1분마다)가 main 을 받아 온 뒤 이 파일을 실행한다.
# 바뀐 게 없으면 아무것도 안 한다. 바뀌었으면: 문법 검사 → 이전 버전 보관 → 교체 → 재시작 → /health 확인.
# 확인이 안 되면 이전 버전으로 되돌리고, 그 커밋은 다음 커밋이 올 때까지 다시 시도하지 않는다.
set -uo pipefail
DIR=${KB_DIR:-/opt/taloric-kb}
SRC=${KB_SRC:-/opt/taloric-kb-src}
APP="$SRC/oracle/knowledge"
SVC=${KB_SVC:-taloric-kb}
PORT=$(grep -s '^PORT=' "$DIR/env" | cut -d= -f2); PORT=${PORT:-8791}
log() { echo "[kb-deploy] $*"; }
healthy() { for _ in $(seq 1 ${KB_TRIES:-15}); do curl -fsS -m 3 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }

# 도구 서버(oracle/tools)도 같은 타이머로 배포한다. 거기서 실패해도 서고 배포에는 영향이 없다.
[ -f "$SRC/oracle/tools/deploy.sh" ] && { bash "$SRC/oracle/tools/deploy.sh" || true; }

new=$(git -C "$SRC" rev-parse HEAD) || exit 1
[ "$new" = "$(cat "$DIR/.failed" 2>/dev/null || true)" ] && exit 0

code=0; schema=0
for f in server.js package.json package-lock.json; do cmp -s "$APP/$f" "$DIR/$f" || code=1; done
cmp -s "$APP/schema.sql" "$DIR/schema.applied.sql" || schema=1
if [ $code = 0 ] && [ $schema = 0 ]; then echo "$new" > "$DIR/.deployed"; exit 0; fi

log "배포 시작 ${new:0:7} (코드 $code, 스키마 $schema)"
node --check "$APP/server.js" || { log "문법 오류, 중단. 서버는 그대로."; echo "$new" > "$DIR/.failed"; exit 1; }

rm -rf "$DIR/prev"; mkdir -p "$DIR/prev"
for f in server.js package.json package-lock.json; do [ -f "$DIR/$f" ] && cp -p "$DIR/$f" "$DIR/prev/$f"; done
deps=0; cmp -s "$APP/package.json" "$DIR/package.json" && cmp -s "$APP/package-lock.json" "$DIR/package-lock.json" || deps=1

rollback() {
  log "되돌립니다: $1"
  for f in server.js package.json package-lock.json; do [ -f "$DIR/prev/$f" ] && cp -p "$DIR/prev/$f" "$DIR/$f"; done
  if [ -d "$DIR/prev/node_modules" ]; then rm -rf "$DIR/node_modules"; mv "$DIR/prev/node_modules" "$DIR/node_modules"; fi
  chown -R taloric-kb "$DIR" 2>/dev/null || true
  systemctl restart "$SVC"
  healthy && log "이전 버전으로 복구 확인" || log "복구 후에도 /health 응답 없음, 직접 확인 필요"
  echo "$new" > "$DIR/.failed"; exit 1
}

if [ $schema = 1 ]; then
  sudo -u postgres psql -q -d kb -v ON_ERROR_STOP=1 -f "$APP/schema.sql" \
    && sudo -u postgres psql -qd kb -c "grant all on all tables in schema public to taloric_kb; grant all on all sequences in schema public to taloric_kb; grant execute on all functions in schema public to taloric_kb" \
    || { log "스키마 적용 실패, 코드는 건드리지 않음"; echo "$new" > "$DIR/.failed"; exit 1; }
  cp "$APP/schema.sql" "$DIR/schema.applied.sql"
fi
if [ $code = 1 ]; then
  [ $deps = 1 ] && [ -d "$DIR/node_modules" ] && mv "$DIR/node_modules" "$DIR/prev/node_modules"
  cp "$APP/server.js" "$APP/package.json" "$APP/package-lock.json" "$DIR/"
  if [ $deps = 1 ]; then (cd "$DIR" && npm ci --omit=dev --silent) || rollback "npm 설치 실패"; fi
  chown -R taloric-kb "$DIR"
  systemctl restart "$SVC"
  healthy || rollback "/health 응답 없음"
fi
echo "$new" > "$DIR/.deployed"; rm -f "$DIR/.failed"
log "배포 완료 ${new:0:7}"
