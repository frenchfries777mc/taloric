#!/bin/bash
# Oracle 서버(Ubuntu, aarch64)에 코딩 모델 서버(llama.cpp)를 깐다. 여러 번 실행해도 안전하다.
# 쓰는 법:  curl -fsSL https://raw.githubusercontent.com/frenchfries777mc/taloric/main/oracle/llm/setup.sh | sudo bash
# 깔고 나면 10분마다 저장소의 oracle/llm/active.json 을 보고 모델·어댑터를 알아서 바꾼다(sync.sh). 바깥에서는 안 보인다(127.0.0.1:8793).
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "sudo 로 실행해 주세요"; exit 1; }
BASE=https://raw.githubusercontent.com/frenchfries777mc/taloric/main/oracle/llm
DIR=/opt/taloric-llm
apt-get install -y -qq cmake g++ git curl python3 >/dev/null
id taloric-llm >/dev/null 2>&1 || useradd --system --home "$DIR" --shell /usr/sbin/nologin taloric-llm
install -d -m 755 "$DIR" "$DIR/models"
if [ ! -x "$DIR/llama.cpp/build/bin/llama-server" ]; then
  echo "== llama.cpp 컴파일 (몇 분, 코어 2개만 씀)"
  [ -d "$DIR/llama.cpp" ] || git clone -q --depth 1 https://github.com/ggml-org/llama.cpp "$DIR/llama.cpp"
  cmake -S "$DIR/llama.cpp" -B "$DIR/llama.cpp/build" -DCMAKE_BUILD_TYPE=Release -DLLAMA_CURL=OFF >/dev/null
  nice -n 19 cmake --build "$DIR/llama.cpp/build" -j2 --target llama-server llama-bench
fi
curl -fsS "$BASE/taloric-llm.service" -o /etc/systemd/system/taloric-llm.service
# 타이머 stub: 매번 최신 sync.sh 를 받아 돌린다(저장소가 공개라 키·비밀 없음, 서고 자동 배포와 같은 방식)
cat > /usr/local/bin/taloric-llm-sync <<STUB
#!/bin/bash
curl -fsS -m 20 "$BASE/sync.sh?t=\$(date +%s)" -o $DIR/sync.sh.new && mv $DIR/sync.sh.new $DIR/sync.sh || echo "[llm-sync] GitHub 에 닿지 않음, 지난번 sync.sh 로 진행"
exec bash $DIR/sync.sh
STUB
chmod 755 /usr/local/bin/taloric-llm-sync
cat > /etc/systemd/system/taloric-llm-sync.service <<'UNIT'
[Unit]
Description=Taloric 코딩 모델 동기화
After=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/bin/taloric-llm-sync
Nice=10
TimeoutStartSec=infinity
UNIT
cat > /etc/systemd/system/taloric-llm-sync.timer <<'UNIT'
[Unit]
Description=Taloric 코딩 모델 동기화 (10분마다)
[Timer]
OnBootSec=3min
OnUnitInactiveSec=10min
[Install]
WantedBy=timers.target
UNIT
chown -R taloric-llm "$DIR/models"
systemctl daemon-reload
systemctl enable taloric-llm >/dev/null 2>&1 || true
systemctl enable --now taloric-llm-sync.timer
echo "== 모델 받기와 첫 실행 (4.7GB, 몇 분)"
/usr/local/bin/taloric-llm-sync || true
echo "끝. 기록: journalctl -u taloric-llm-sync -n 20 / 속도 시험: $DIR/llama.cpp/build/bin/llama-bench -m \$(ls $DIR/models/*.gguf | head -1) -t 3 -p 256 -n 128"
