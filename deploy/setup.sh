#!/usr/bin/env bash
# ===========================================================================
# AGSoft Play — Ubuntu/Debian VPS bootstrap (idempotent, safe to re-run)
#
#   Usage (on the VPS, from inside the agsoft-app folder):
#     sudo bash deploy/setup.sh play.example.com
#     sudo bash deploy/setup.sh play.example.com --mode docker --email you@example.com
#     sudo bash deploy/setup.sh play.example.com --mode systemd --no-ssl
#
#   Options:
#     --mode systemd|docker   systemd + nginx + certbot (default)  |  Docker Compose + Caddy
#     --email you@example.com Let's Encrypt account email (recommended)
#     --no-ssl                Skip certificate issuance (HTTP only; useful before DNS is ready)
#     --www                   Also request a certificate for www.<domain> (DNS must exist)
#     --skip-firewall         Do not touch ufw
#
#   What it does:
#     1. Installs base tools, Node.js >= 20 (systemd mode) or Docker + Compose plugin (docker mode)
#     2. Creates a dedicated `agsoft` system user and copies the app to /opt/agsoft-app
#     3. Creates /opt/agsoft-app/.env from .env.production.example on first run
#        (generates a strong ADMIN_PASSWORD + SESSION_SECRET, sets DOMAIN, chmod 600)
#        — an existing .env and data/store.json are NEVER overwritten
#     4. Installs the systemd unit (or starts the compose stack)
#     5. Configures nginx + Let's Encrypt (systemd) or Caddy automatic HTTPS (docker)
#     6. Opens SSH + 80/443 in ufw and prints verification steps
#
#   Nothing here deletes application data. Re-running is safe.
# ===========================================================================
set -euo pipefail

APP_USER="agsoft"
APP_DIR="/opt/agsoft-app"
SERVICE="agsoft"
DOMAIN=""
MODE="systemd"
EMAIL=""
NO_SSL=0
WANT_WWW=0
SKIP_FIREWALL=0

log()  { printf '\033[1;36m[setup]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m[error]\033[0m %s\n' "$*" >&2; exit 1; }

usage() {
  sed -n '2,32p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
}

# ------------------------------ arguments ---------------------------------
while [ $# -gt 0 ]; do
  case "$1" in
    --mode) MODE="${2:-}"; shift 2 ;;
    --mode=*) MODE="${1#*=}"; shift ;;
    --email) EMAIL="${2:-}"; shift 2 ;;
    --email=*) EMAIL="${1#*=}"; shift ;;
    --no-ssl) NO_SSL=1; shift ;;
    --www) WANT_WWW=1; shift ;;
    --skip-firewall) SKIP_FIREWALL=1; shift ;;
    -h|--help) usage ;;
    -*) die "Unknown option: $1 (try --help)" ;;
    *) DOMAIN="$1"; shift ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "Run as root:  sudo bash deploy/setup.sh <domain>"
[ -n "$DOMAIN" ] || die "Domain is required. Example: sudo bash deploy/setup.sh play.example.com"
[[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || die "Invalid domain: $DOMAIN"
DOMAIN="$(printf '%s' "$DOMAIN" | tr '[:upper:]' '[:lower:]')"
case "$MODE" in systemd|docker) ;; *) die "--mode must be 'systemd' or 'docker'" ;; esac

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
[ -f "$SRC_DIR/server/index.js" ] || die "Cannot find server/index.js next to deploy/ — run this script from inside the agsoft-app folder."
[ -f "$SRC_DIR/package.json" ] || die "package.json missing in $SRC_DIR"

export DEBIAN_FRONTEND=noninteractive
APT_UPDATED=0
apt_update_once() { if [ "$APT_UPDATED" -eq 0 ]; then apt-get update -y -qq; APT_UPDATED=1; fi; }
apt_install() { apt_update_once; apt-get install -y -qq "$@"; }

# ------------------------------ OS check ----------------------------------
[ -r /etc/os-release ] || die "/etc/os-release not found — this script targets Ubuntu/Debian."
# shellcheck disable=SC1091
. /etc/os-release
case "${ID:-}" in
  ubuntu|debian|linuxmint|pop) log "Detected ${PRETTY_NAME:-$ID}" ;;
  *) warn "Untested distribution '${ID:-unknown}' — continuing because apt-get exists." ;;
esac
command -v apt-get >/dev/null 2>&1 || die "apt-get not found — this script is for Ubuntu/Debian."

# ------------------------------ base packages -----------------------------
log "Installing base packages (curl, ca-certificates, rsync, openssl, ufw)…"
apt_install curl ca-certificates rsync openssl ufw

# ------------------------------ Node.js (systemd mode) --------------------
install_node_systemd() {
  local major=0
  if command -v node >/dev/null 2>&1; then
    major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  fi
  if [ "$major" -ge 20 ] 2>/dev/null; then
    log "Node.js $(node -v) already installed (>= 20)."
  else
    log "Installing Node.js 22 LTS from NodeSource…"
    apt_install gnupg
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt_update_once
    apt-get install -y -qq nodejs
  fi
  command -v node >/dev/null 2>&1 || die "Node.js installation failed."
  log "Node.js $(node -v) at $(command -v node)"
}

# ------------------------------ Docker (docker mode) ----------------------
install_docker() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    log "Docker + Compose plugin already installed: $(docker --version)"
  else
    log "Installing Docker Engine + Compose plugin from get.docker.com…"
    curl -fsSL https://get.docker.com | sh
    apt_install docker-compose-plugin || true
    command -v docker >/dev/null 2>&1 || die "Docker installation failed."
    docker compose version >/dev/null 2>&1 || die "Docker Compose plugin is missing. Install 'docker-compose-plugin' and re-run."
  fi
  systemctl enable --now docker >/dev/null 2>&1 || true
}

# ------------------------------ user + app copy ---------------------------
log "Creating system user '$APP_USER' (if missing)…"
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin --user-group "$APP_USER"
fi

log "Copying application to $APP_DIR (preserving .env and data/)…"
mkdir -p "$APP_DIR/data"
# No --delete: files removed upstream stay harmless, and user data is never touched.
# .env, runtime data, local scratch and screenshots are excluded from the copy.
rsync -a \
  --exclude '.git/' --exclude 'node_modules/' --exclude '.env' --exclude '.env.*' \
  --exclude 'data/' --exclude 'work/' --exclude 'files/' --exclude 'docs/' \
  --exclude '*.log' --exclude '*.tmp' \
  "$SRC_DIR"/ "$APP_DIR"/
# Keep the example env files available on the server for reference.
cp -f "$SRC_DIR/.env.production.example" "$APP_DIR/.env.production.example" 2>/dev/null || true
cp -f "$SRC_DIR/.env.example" "$APP_DIR/.env.example" 2>/dev/null || true

# ------------------------------ .env bootstrap ----------------------------
ENV_FILE="$APP_DIR/.env"
NEW_ADMIN_PASSWORD=""
if [ ! -f "$ENV_FILE" ]; then
  log "First run: creating $ENV_FILE from .env.production.example…"
  cp "$APP_DIR/.env.production.example" "$ENV_FILE"
  NEW_ADMIN_PASSWORD="$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-20)"
  NEW_SESSION_SECRET="$(openssl rand -hex 32)"
  # Escape for sed replacement (base64 alphabet + hex is safe, but be defensive).
  esc_pw="$(printf '%s' "$NEW_ADMIN_PASSWORD" | sed -e 's/[\/&|]/\\&/g')"
  sed -i -E "s|^ADMIN_PASSWORD=.*|ADMIN_PASSWORD=${esc_pw}|" "$ENV_FILE"
  sed -i -E "s|^SESSION_SECRET=.*|SESSION_SECRET=${NEW_SESSION_SECRET}|" "$ENV_FILE"
  sed -i -E "s|^DOMAIN=.*|DOMAIN=${DOMAIN}|" "$ENV_FILE"
  sed -i -E "s|^TRUST_PROXY=.*|TRUST_PROXY=true|" "$ENV_FILE"
  sed -i -E "s|^PORT=.*|PORT=3000|" "$ENV_FILE"
else
  log "Keeping existing $ENV_FILE (not overwritten)."
  # Only make sure the domain / proxy flags match this run.
  if grep -qE '^DOMAIN=' "$ENV_FILE"; then
    sed -i -E "s|^DOMAIN=.*|DOMAIN=${DOMAIN}|" "$ENV_FILE"
  else
    printf '\nDOMAIN=%s\n' "$DOMAIN" >> "$ENV_FILE"
  fi
  if grep -qE '^TRUST_PROXY=' "$ENV_FILE"; then
    sed -i -E "s|^TRUST_PROXY=.*|TRUST_PROXY=true|" "$ENV_FILE"
  else
    printf 'TRUST_PROXY=true\n' >> "$ENV_FILE"
  fi
fi
chown root:"$APP_USER" "$ENV_FILE"
chmod 640 "$ENV_FILE"
chown -R "$APP_USER":"$APP_USER" "$APP_DIR/data"
chown -R root:root "$APP_DIR/server" "$APP_DIR/provider" "$APP_DIR/public" "$APP_DIR/scripts" "$APP_DIR/package.json" 2>/dev/null || true

# ------------------------------ firewall ----------------------------------
if [ "$SKIP_FIREWALL" -eq 0 ] && command -v ufw >/dev/null 2>&1; then
  log "Configuring ufw (SSH + 80/443)…"
  ufw allow OpenSSH >/dev/null 2>&1 || true
  ufw allow 22/tcp >/dev/null 2>&1 || true
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
  ufw allow 443/udp >/dev/null 2>&1 || true
  ufw --force enable >/dev/null 2>&1 || true
  ufw status | sed -n '1,12p' || true
else
  warn "Skipping ufw configuration."
fi

# ------------------------------ mode: systemd -----------------------------
if [ "$MODE" = "systemd" ]; then
  install_node_systemd

  log "Installing systemd unit /etc/systemd/system/${SERVICE}.service…"
  install -m 0644 "$APP_DIR/deploy/agsoft.service" "/etc/systemd/system/${SERVICE}.service"
  systemctl daemon-reload
  systemctl enable "$SERVICE" >/dev/null 2>&1 || true
  systemctl restart "$SERVICE"

  log "Installing nginx…"
  apt_install nginx
  # Disable the stock default site so our server block owns port 80.
  rm -f /etc/nginx/sites-enabled/default
  sed "s/__DOMAIN__/${DOMAIN}/g" "$APP_DIR/nginx/agsoft.conf" > /etc/nginx/sites-available/agsoft.conf
  ln -sf /etc/nginx/sites-available/agsoft.conf /etc/nginx/sites-enabled/agsoft.conf
  nginx -t
  systemctl enable nginx >/dev/null 2>&1 || true
  systemctl reload nginx

  # Wait for the app to answer locally before touching certificates.
  ok=0
  for _ in $(seq 1 20); do
    if curl -fsS -m 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then ok=1; break; fi
    sleep 1
  done
  if [ "$ok" -eq 1 ]; then log "App is healthy on 127.0.0.1:3000."; else warn "App did not answer /api/health yet — check: journalctl -u ${SERVICE} -n 50"; fi

  if [ "$NO_SSL" -eq 0 ]; then
    log "Installing certbot and requesting a Let's Encrypt certificate for ${DOMAIN}…"
    apt_install certbot python3-certbot-nginx
    CERT_DOMAINS=(-d "$DOMAIN")
    if [ "$WANT_WWW" -eq 1 ]; then CERT_DOMAINS+=(-d "www.${DOMAIN}"); fi
    if [ -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]; then
      log "Certificate already exists for ${DOMAIN}; trying an idempotent re-issue (expands SANs if needed)…"
    fi
    if [ -n "$EMAIL" ]; then
      certbot --nginx "${CERT_DOMAINS[@]}" --redirect --agree-tos --non-interactive -m "$EMAIL" --keep-until-expiring || warn "certbot failed — is the DNS A record for ${DOMAIN} pointing to this server? Re-run later: sudo certbot --nginx -d ${DOMAIN}"
    else
      certbot --nginx "${CERT_DOMAINS[@]}" --redirect --agree-tos --non-interactive --register-unsafely-without-email --keep-until-expiring || warn "certbot failed — is the DNS A record for ${DOMAIN} pointing to this server? Re-run later: sudo certbot --nginx -d ${DOMAIN}"
    fi
    systemctl enable --now certbot.timer >/dev/null 2>&1 || true
  else
    warn "Skipping TLS (--no-ssl). Site is HTTP only on http://${DOMAIN}. Enable later with: sudo certbot --nginx -d ${DOMAIN}"
  fi

  SCHEME="http"; [ "$NO_SSL" -eq 0 ] && [ -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ] && SCHEME="https"

# ------------------------------ mode: docker ------------------------------
else
  install_docker
  cd "$APP_DIR"
  # Compose reads DOMAIN from .env; make sure the placeholder is replaced.
  if grep -qE '^DOMAIN=yourdomain\.com$' "$ENV_FILE" 2>/dev/null || ! grep -qE '^DOMAIN=' "$ENV_FILE"; then
    sed -i -E "s|^DOMAIN=.*|DOMAIN=${DOMAIN}|" "$ENV_FILE" 2>/dev/null || true
    grep -qE '^DOMAIN=' "$ENV_FILE" || printf 'DOMAIN=%s\n' "$DOMAIN" >> "$ENV_FILE"
  fi
  if [ -n "$EMAIL" ] && ! grep -qE '^ADMIN_EMAIL=' "$ENV_FILE"; then
    printf 'ADMIN_EMAIL=%s\n' "$EMAIL" >> "$ENV_FILE"
  fi
  # Docker bind mounts / volume access: container runs as uid 10001 (agsoft inside image).
  chown -R 10001:10001 "$APP_DIR/data"

  if [ "$NO_SSL" -eq 0 ]; then
    log "Starting stack with Caddy automatic HTTPS (docker compose --profile https)…"
    docker compose --profile https up -d --build
    SCHEME="https"
  else
    log "Starting app only (docker compose up -d --build) — bind 127.0.0.1:3000…"
    docker compose up -d --build
    SCHEME="http"
  fi
  ok=0
  for _ in $(seq 1 25); do
    if curl -fsS -m 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then ok=1; break; fi
    sleep 1
  done
  if [ "$ok" -eq 1 ]; then log "App is healthy on 127.0.0.1:3000."; else warn "App did not answer /api/health yet — check: docker compose logs -f app"; fi
fi

# ------------------------------ summary -----------------------------------
echo
echo "==========================================================================="
echo " AGSoft Play setup finished"
echo "==========================================================================="
echo " App directory : $APP_DIR"
echo " Mode          : $MODE"
echo " Domain        : $DOMAIN   (make sure the DNS A record points to this server)"
echo " Local health  : $(curl -fsS -m 3 http://127.0.0.1:3000/api/health 2>/dev/null || echo 'not responding yet')"
echo " Public URL    : ${SCHEME}://${DOMAIN}"
echo " Admin panel   : ${SCHEME}://${DOMAIN}/admin"
echo
echo " NEXT STEPS"
echo " 1) Put your Agsoft credentials in $ENV_FILE  (sudo nano $ENV_FILE)"
echo "      AGSOFT_MERCHANT_CODE / AGSOFT_SECRET_KEY / AGSOFT_USERNAME / AGSOFT_PASSWORD / AGSOFT_MERCHANT_NAME"
echo "      Keep DEMO_MODE=true until 'npm run probe' (or the admin Settings page) reports authVerified=true."
if [ -n "$NEW_ADMIN_PASSWORD" ]; then
  echo "    A strong ADMIN_PASSWORD was generated: $NEW_ADMIN_PASSWORD"
  echo "    (stored in $ENV_FILE — note it down and keep the file private)"
else
  echo "    ADMIN_PASSWORD is whatever is in your existing $ENV_FILE (default 'admin123' is NOT safe for production)."
fi
if [ "$MODE" = "systemd" ]; then
  echo " 2) Apply env changes:  sudo systemctl restart ${SERVICE}"
  echo " 3) Logs:               journalctl -u ${SERVICE} -f      nginx: tail -f /var/log/nginx/agsoft.error.log"
else
  echo " 2) Apply env changes:  cd $APP_DIR && docker compose up -d"
  echo " 3) Logs:               cd $APP_DIR && docker compose logs -f app"
fi
echo " 4) Verify:             curl -fsS ${SCHEME}://${DOMAIN}/api/health"
echo " 5) Whitelist this server's outbound IP with Agsoft:  curl -4 -s ifconfig.me"
echo " 6) Full guide:         $APP_DIR/DEPLOY.md"
echo "==========================================================================="
