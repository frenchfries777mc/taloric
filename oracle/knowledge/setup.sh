#!/bin/bash
# Oracle 서버(Ubuntu 22.04, aarch64)에 Taloric 서고를 깐다. 여러 번 실행해도 안전하다(이미 있으면 건너뜀).
# 쓰는 법:  sudo bash setup.sh            (검색 서버까지)
#           sudo CF_TUNNEL_TOKEN=... bash setup.sh   (Cloudflare 터널까지 한 번에)
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "sudo 로 실행해 주세요"; exit 1; }
DIR=/opt/taloric-kb
HERE="$(cd "$(dirname "$0")" && pwd)"

echo "== 1/5 Postgres 16 + pgvector"
if ! command -v psql >/dev/null || ! dpkg -s postgresql-16-pgvector >/dev/null 2>&1; then
  apt-get update -qq
  apt-get install -y -qq curl ca-certificates gnupg lsb-release
  install -d /usr/share/postgresql-common/pgdg
  curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" > /etc/apt/sources.list.d/pgdg.list
  apt-get update -qq
  apt-get install -y -qq postgresql-16 postgresql-16-pgvector
fi
# 게임 서버와 같이 쓰므로 메모리를 작게 묶는다.
cat > /etc/postgresql/16/main/conf.d/taloric.conf <<'CONF'
listen_addresses = 'localhost'
shared_buffers = 1GB
effective_cache_size = 4GB
work_mem = 16MB
maintenance_work_mem = 512MB
max_connections = 20
CONF
systemctl restart postgresql

echo "== 2/5 DB 와 계정"
install -d -m 700 "$DIR"
if [ ! -f "$DIR/env" ]; then
  PGPASS=$(openssl rand -hex 24); TOKEN=$(openssl rand -hex 32)
  sudo -u postgres psql -qc "create role taloric_kb login password '$PGPASS'" 2>/dev/null || sudo -u postgres psql -qc "alter role taloric_kb password '$PGPASS'"
  sudo -u postgres psql -qtc "select 1 from pg_database where datname='kb'" | grep -q 1 || sudo -u postgres createdb -O taloric_kb kb
  printf 'PGURL=postgres://taloric_kb:%s@127.0.0.1:5432/kb\nORACLE_TOKEN=%s\nPORT=8791\n' "$PGPASS" "$TOKEN" > "$DIR/env"
  chmod 600 "$DIR/env"
fi
# 넣기 전용 비밀 값(없으면 만든다). 읽기용 ORACLE_TOKEN 과 다르다.
grep -q '^ORACLE_WRITE_TOKEN=' "$DIR/env" || printf 'ORACLE_WRITE_TOKEN=%s\n' "$(openssl rand -hex 32)" >> "$DIR/env"
sudo -u postgres psql -q -d kb -f "$HERE/schema.sql"
sudo -u postgres psql -qd kb -c "grant all on all tables in schema public to taloric_kb; grant all on all sequences in schema public to taloric_kb; grant execute on all functions in schema public to taloric_kb"

echo "== 3/5 Node 20"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash - >/dev/null
  apt-get install -y -qq nodejs
fi

echo "== 4/5 검색 서버"
cp "$HERE/server.js" "$HERE/package.json" "$DIR/"
(cd "$DIR" && npm install --omit=dev --silent)
id taloric-kb >/dev/null 2>&1 || useradd --system --home "$DIR" --shell /usr/sbin/nologin taloric-kb
chown -R taloric-kb "$DIR"
cat > /etc/systemd/system/taloric-kb.service <<UNIT
[Unit]
Description=Taloric 서고 검색
After=postgresql.service
[Service]
User=taloric-kb
WorkingDirectory=$DIR
EnvironmentFile=$DIR/env
ExecStart=/usr/bin/node server.js
Restart=always
Nice=10
MemoryMax=512M
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload; systemctl enable taloric-kb; systemctl restart taloric-kb
sleep 2; curl -fsS http://127.0.0.1:8791/health && echo

echo "== 5/5 Cloudflare 터널(선택)"
if [ -n "${CF_TUNNEL_TOKEN:-}" ]; then
  if ! command -v cloudflared >/dev/null; then
    curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64.deb -o /tmp/cloudflared.deb
    dpkg -i /tmp/cloudflared.deb
  fi
  cloudflared service uninstall >/dev/null 2>&1 || true
  cloudflared service install "$CF_TUNNEL_TOKEN"
  echo "터널 연결됨. 터널의 공개 호스트 이름을 http://localhost:8791 로 연결해 주세요."
else
  echo "터널은 아직 안 깔았어요(CF_TUNNEL_TOKEN 없음)."
fi
echo "== 6/6 자동 배포"
bash "$HERE/autodeploy-install.sh"
echo
echo "완료. 비밀 값은 $DIR/env 에 있어요: ORACLE_TOKEN(검색용, Cloudflare Worker 에), ORACLE_WRITE_TOKEN(넣기용, GitHub Secrets 에). 채팅에 붙이지 마세요."
