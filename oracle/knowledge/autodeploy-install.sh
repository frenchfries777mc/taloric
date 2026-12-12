#!/bin/bash
# 서고 자동 배포를 한 번 깐다(여러 번 실행해도 안전). 쓰는 법:  sudo bash autodeploy-install.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "sudo 로 실행해 주세요"; exit 1; }
URL=https://github.com/frenchfries777mc/taloric.git
cat > /usr/local/bin/taloric-kb-deploy <<STUB
#!/bin/bash
SRC=/opt/taloric-kb-src
[ -d \$SRC/.git ] || git clone -q --depth 1 -b main $URL \$SRC || exit 0
git -C \$SRC fetch -q --depth 1 origin main && git -C \$SRC reset -q --hard FETCH_HEAD || { echo "[kb-deploy] GitHub 에 닿지 않음, 다음에 다시"; exit 0; }
exec bash \$SRC/oracle/knowledge/deploy.sh
STUB
chmod 755 /usr/local/bin/taloric-kb-deploy
cat > /etc/systemd/system/taloric-kb-deploy.service <<'UNIT'
[Unit]
Description=Taloric 서고 자동 배포
After=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/bin/taloric-kb-deploy
Nice=10
TimeoutStartSec=300
UNIT
cat > /etc/systemd/system/taloric-kb-deploy.timer <<'UNIT'
[Unit]
Description=Taloric 서고 자동 배포 (1분마다)
[Timer]
OnBootSec=2min
OnUnitInactiveSec=1min
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now taloric-kb-deploy.timer
systemctl start taloric-kb-deploy.service || true
echo "자동 배포 켜짐. 기록: journalctl -u taloric-kb-deploy -n 20"
