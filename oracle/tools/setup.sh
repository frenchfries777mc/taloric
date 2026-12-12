#!/bin/bash
# Oracle 서버(Ubuntu 22.04, aarch64)에 Taloric 도구 서버를 깐다. 서고(oracle/knowledge/setup.sh)를 먼저 깔았어야 한다(같은 ORACLE_TOKEN 에서 도구용 비밀 값을 만든다).
# 여러 번 실행해도 안전하다(코드와 서비스만 새로 덮는다).   쓰는 법:  sudo bash setup.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "sudo 로 실행해 주세요"; exit 1; }
DIR=/opt/taloric-tools
KB=/opt/taloric-kb/env
HERE="$(cd "$(dirname "$0")" && pwd)"
[ -f "$KB" ] || { echo "서고가 먼저 깔려 있어야 해요($KB 없음). oracle/knowledge/setup.sh 부터 실행해 주세요."; exit 1; }

echo "== 1/4 코드와 계정"
command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || { echo "Node 20 이상이 필요해요(서고 설치가 깔아 둠)"; exit 1; }
id taloric-tools >/dev/null 2>&1 || useradd --system --home "$DIR" --shell /usr/sbin/nologin taloric-tools
install -d -m 755 "$DIR" "$DIR/tools"
cp "$HERE/server.js" "$HERE/netguard.js" "$HERE/package.json" "$HERE/package-lock.json" "$DIR/"
cp "$HERE"/tools/*.js "$DIR/tools/"
(cd "$DIR" && npm ci --omit=dev --silent)

command -v python3 >/dev/null && command -v unshare >/dev/null && command -v prlimit >/dev/null || apt-get install -y -qq python3 util-linux   # 코드 실행 확인(run 도구)에 필요
echo "== 2/4 크롬 (처음 한 번 수백 MB 내려받아요)"
export PLAYWRIGHT_BROWSERS_PATH="$DIR/browsers"
(cd "$DIR" && npx playwright-core install --with-deps chromium)

echo "== 3/4 설정"
if [ ! -f "$DIR/env" ]; then
  ARGS=""
  # 크롬 샌드박스(사용자 네임스페이스)가 안 되는 서버면 샌드박스만 끈다. 바깥 연결은 어차피 netguard 프록시로만 나가고 세션마다 새 프로필이다.
  sudo -u taloric-tools unshare -U true 2>/dev/null || { ARGS="--no-sandbox"; echo "(이 서버는 크롬 샌드박스를 못 써서 --no-sandbox 로 켭니다)"; }
  printf 'PORT=8792\nPLAYWRIGHT_BROWSERS_PATH=%s\nTOOLS_CHROME_ARGS=%s\nTOOLS_BROWSER_MAX=2\n' "$DIR/browsers" "$ARGS" > "$DIR/env"
fi
# 읽기용 비밀 값은 서고 설정에서 그대로 가져온다(도구용 값은 서버가 여기서 따로 만든다). 매번 다시 맞춘다.
grep -v '^ORACLE_TOKEN=' "$DIR/env" > "$DIR/env.new" || true
grep '^ORACLE_TOKEN=' "$KB" >> "$DIR/env.new"
mv "$DIR/env.new" "$DIR/env"
chown -R root:root "$DIR"; chmod -R a+rX "$DIR"
chmod 600 "$DIR/env"   # 비밀 값이 든 파일만 root 만 읽는다(systemd 가 root 로 읽어 서비스에 넘긴다)

echo "== 4/4 서비스"
cat > /etc/systemd/system/taloric-tools.service <<UNIT
[Unit]
Description=Taloric 도구 서버
After=network-online.target
[Service]
User=taloric-tools
WorkingDirectory=$DIR
EnvironmentFile=$DIR/env
ExecStart=/usr/bin/node server.js
Restart=always
Nice=10
MemoryMax=2G
TasksMax=512
PrivateTmp=true
Environment=HOME=/tmp
ProtectHome=true
ProtectSystem=full
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload; systemctl enable taloric-tools; systemctl restart taloric-tools
sudo -u taloric-tools unshare -U -n true 2>/dev/null && echo "코드 실행 샌드박스 사용 가능" || echo "(이 서버는 새 네트워크 공간을 못 만들어 코드 실행 확인은 꺼진 채로 둡니다. 서버 브라우저는 영향 없음)"
sleep 2; curl -fsS http://127.0.0.1:8792/health && echo
echo "완료. 터널의 공개 호스트 이름 tools 를 http://localhost:8792 로 연결하고, Worker 변수 ORACLE_TOOLS_URL 을 넣어 주세요(taloric-handoff/46 안내). 새 비밀 값은 없어요."
