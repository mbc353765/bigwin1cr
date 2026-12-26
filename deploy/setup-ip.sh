#!/usr/bin/env bash
# ===========================================================================
# BigWin1CR — no-domain VPS bootstrap (IP only, HTTP on port 80)
#
#   Usage (on the VPS, from inside the app folder):
#     sudo bash deploy/setup-ip.sh
#     sudo bash deploy/setup-ip.sh --port 80
#
#   What it does:
#     1. Installs Node.js >= 20 (NodeSource) if missing
#     2. Creates the `agsoft` system user and copies the app to /opt/agsoft-app
#     3. Creates /opt/agsoft-app/.env (keeps an existing one; generates
#        ADMIN_PASSWORD + SESSION_SECRET on first run; PORT=80, DEMO_MODE=true)
#     4. Installs + starts the systemd service `agsoft`
#     5. Opens the app port in ufw (if ufw is active)
#     6. Prints the URL: http://<server-ip>
#
#   Re-running is safe. Application data in /opt/agsoft-app/data is never deleted.
# ===========================================================================
set -euo pipefail

APP_USER="agsoft"
APP_DIR="/opt/agsoft-app"
SERVICE="agsoft"
PORT="80"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 1 ;;
  esac
done

[ "$(id -u)" -eq 0 ] || { echo "Run as root: sudo bash deploy/setup-ip.sh" >&2; exit 1; }
case "$PORT" in ''|*[!0-9]*) echo "Invalid port: $PORT" >&2; exit 1 ;; esac

echo "==> 1/6 Node.js"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -lt 20 ]; then
  if command -v apt-get >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y
    apt-get install -y ca-certificates curl gnupg
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y nodejs
  else
    echo "Install Node.js >= 20 manually, then re-run." >&2; exit 1
  fi
fi
NODE_BIN="$(command -v node)"
echo "    node $("$NODE_BIN" -v) at $NODE_BIN"

echo "==> 2/6 user + files"
if ! id "$APP_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
fi
mkdir -p "$APP_DIR"
if [ "$SRC_DIR" != "$APP_DIR" ]; then
  for item in server provider public scripts tests package.json README.md DEPLOY.md .env.example .env.production.example; do
    [ -e "$SRC_DIR/$item" ] && cp -r "$SRC_DIR/$item" "$APP_DIR/"
  done
fi
mkdir -p "$APP_DIR/data"

echo "==> 3/6 .env"
ENV_FILE="$APP_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  if [ -f "$SRC_DIR/.env" ] && [ "$SRC_DIR" != "$APP_DIR" ]; then
    cp "$SRC_DIR/.env" "$ENV_FILE"
  else
    cp "$APP_DIR/.env.example" "$ENV_FILE"
  fi
  ADMIN_PW="$(openssl rand -base64 12 2>/dev/null | tr -d '/+=' | cut -c1-14 || echo 'admin123')"
  SESSION_SEC="$(openssl rand -hex 32 2>/dev/null || echo "$(date +%s)-change-me")"
  sed -i "s|^ADMIN_PASSWORD=.*|ADMIN_PASSWORD=${ADMIN_PW}|" "$ENV_FILE" || true
  sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=${SESSION_SEC}|" "$ENV_FILE" || true
  grep -q '^ADMIN_PASSWORD=' "$ENV_FILE" || echo "ADMIN_PASSWORD=${ADMIN_PW}" >> "$ENV_FILE"
  grep -q '^SESSION_SECRET=' "$ENV_FILE" || echo "SESSION_SECRET=${SESSION_SEC}" >> "$ENV_FILE"
  grep -q '^PORT=' "$ENV_FILE" || echo "PORT=${PORT}" >> "$ENV_FILE"
  echo "    generated ADMIN_PASSWORD (see $ENV_FILE)"
fi
sed -i "s|^PORT=.*|PORT=${PORT}|" "$ENV_FILE" || true
grep -q '^PORT=' "$ENV_FILE" || echo "PORT=${PORT}" >> "$ENV_FILE"
grep -q '^TRUST_PROXY=' "$ENV_FILE" || echo "TRUST_PROXY=false" >> "$ENV_FILE"
chmod 600 "$ENV_FILE"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

echo "==> 4/6 systemd service"
cat > "/etc/systemd/system/${SERVICE}.service" <<UNIT
[Unit]
Description=BigWin1CR — player lobby + admin panel
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_USER}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${APP_DIR}/.env
ExecStart=${NODE_BIN} server/index.js
Restart=always
RestartSec=3
TimeoutStopSec=15
KillSignal=SIGTERM
StandardOutput=journal
StandardError=journal
SyslogIdentifier=${SERVICE}
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
ReadWritePaths=${APP_DIR}/data
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable "${SERVICE}" >/dev/null 2>&1 || true
systemctl restart "${SERVICE}"

echo "==> 5/6 firewall"
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow "${PORT}/tcp" >/dev/null 2>&1 || true
  echo "    ufw: allowed ${PORT}/tcp"
else
  echo "    ufw not active — make sure port ${PORT} is open in the provider firewall"
fi

echo "==> 6/6 health check"
sleep 2
if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
  IP="$(curl -fsS --max-time 5 https://ifconfig.me 2>/dev/null || echo '<VPS-IP>')"
  echo
  echo "Done.  Player:  http://${IP}${PORT:+:$PORT}"
  echo "       Admin:   http://${IP}${PORT:+:$PORT}/admin"
  echo "       Admin password: see ADMIN_PASSWORD in ${ENV_FILE}"
  echo "       Logs:    journalctl -u ${SERVICE} -f"
else
  echo "Service did not answer on port ${PORT}. Check: journalctl -u ${SERVICE} -n 50" >&2
  exit 1
fi
