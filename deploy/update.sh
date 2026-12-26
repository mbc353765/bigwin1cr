#!/usr/bin/env bash
# ===========================================================================
# AGSoft Play — update an installed VPS deployment (safe, keeps .env + data)
#
#   Usage (on the VPS):
#     sudo bash deploy/update.sh                      # auto-detect systemd vs docker
#     sudo bash deploy/update.sh --mode systemd
#     sudo bash deploy/update.sh --mode docker --source /tmp/agsoft-app
#
#   How code gets to /opt/agsoft-app:
#     - If /opt/agsoft-app is a git clone (.git exists): `git pull --ff-only`
#       (add --branch <name> to pull a specific branch).
#     - Otherwise: rsync from --source (default: the folder containing this
#       script's parent, i.e. the agsoft-app directory you run it from).
#       Use this after uploading a new release:  scp -r agsoft-app user@vps:/tmp/
#
#   Always: backs up data/store.json first, never copies .env or data/ over the
#   live ones, rebuilds/restarts, then checks /api/health on 127.0.0.1:3000.
# ===========================================================================
set -euo pipefail

APP_DIR="/opt/agsoft-app"
APP_USER="agsoft"
SERVICE="agsoft"
MODE="auto"
SOURCE=""
BRANCH=""

log()  { printf '\033[1;36m[update]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m[error]\033[0m %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --mode) MODE="${2:-}"; shift 2 ;;
    --mode=*) MODE="${1#*=}"; shift ;;
    --source) SOURCE="${2:-}"; shift 2 ;;
    --source=*) SOURCE="${1#*=}"; shift ;;
    --branch) BRANCH="${2:-}"; shift 2 ;;
    --branch=*) BRANCH="${1#*=}"; shift ;;
    -h|--help) sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Unknown option: $1" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "Run as root: sudo bash deploy/update.sh"
[ -d "$APP_DIR" ] || die "$APP_DIR not found — run deploy/setup.sh first."
case "$MODE" in auto|systemd|docker) ;; *) die "--mode must be auto, systemd or docker" ;; esac

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[ -n "$SOURCE" ] || SOURCE="$(cd "$SCRIPT_DIR/.." && pwd)"
[ -d "$SOURCE" ] || die "Source directory not found: $SOURCE"

# ------------------------------ detect mode -------------------------------
if [ "$MODE" = "auto" ]; then
  if [ -f "$APP_DIR/docker-compose.yml" ] && command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' 2>/dev/null | grep -q '^agsoft-app$'; then
    MODE="docker"
  elif systemctl list-unit-files 2>/dev/null | grep -qE "^${SERVICE}\.service"; then
    MODE="systemd"
  else
    MODE="systemd"
  fi
fi
log "Update mode: $MODE"

# ------------------------------ backup data -------------------------------
BACKUP_DIR="$APP_DIR/backups"
mkdir -p "$BACKUP_DIR"
if [ -f "$APP_DIR/data/store.json" ]; then
  STAMP="$(date +%Y%m%d-%H%M%S)"
  cp -f "$APP_DIR/data/store.json" "$BACKUP_DIR/store-${STAMP}.json"
  log "Backed up data/store.json -> $BACKUP_DIR/store-${STAMP}.json"
  # Keep the 20 newest backups.
  ls -1t "$BACKUP_DIR"/store-*.json 2>/dev/null | tail -n +21 | xargs -r rm -f
fi

# ------------------------------ fetch new code ----------------------------
if [ -d "$APP_DIR/.git" ]; then
  log "Pulling latest code with git…"
  git -C "$APP_DIR" fetch --prune
  if [ -n "$BRANCH" ]; then git -C "$APP_DIR" checkout "$BRANCH"; fi
  git -C "$APP_DIR" pull --ff-only
elif [ "$(cd "$SOURCE" && pwd)" = "$(cd "$APP_DIR" && pwd)" ]; then
  log "Source and $APP_DIR are the same directory — skipping copy (restart only)."
else
  [ -f "$SOURCE/server/index.js" ] || die "$SOURCE does not look like the agsoft-app folder (server/index.js missing)."
  log "Syncing code from $SOURCE -> $APP_DIR (keeping .env and data/)…"
  mkdir -p "$APP_DIR/data"
  rsync -a \
    --exclude '.git/' --exclude 'node_modules/' --exclude '.env' --exclude '.env.*' \
    --exclude 'data/' --exclude 'work/' --exclude 'files/' --exclude 'docs/' \
    --exclude 'backups/' --exclude '*.log' --exclude '*.tmp' \
    "$SOURCE"/ "$APP_DIR"/
  cp -f "$SOURCE/.env.production.example" "$APP_DIR/.env.production.example" 2>/dev/null || true
  cp -f "$SOURCE/.env.example" "$APP_DIR/.env.example" 2>/dev/null || true
fi

if [ "$MODE" = "systemd" ]; then
  chown -R root:root "$APP_DIR/server" "$APP_DIR/provider" "$APP_DIR/public" "$APP_DIR/scripts" "$APP_DIR/package.json" 2>/dev/null || true
  chown -R "$APP_USER":"$APP_USER" "$APP_DIR/data"
  [ -f "$APP_DIR/.env" ] && chown root:"$APP_USER" "$APP_DIR/.env" && chmod 640 "$APP_DIR/.env"
  # Refresh the unit file if it changed, then restart.
  if [ -f "$APP_DIR/deploy/agsoft.service" ]; then
    install -m 0644 "$APP_DIR/deploy/agsoft.service" "/etc/systemd/system/${SERVICE}.service"
    systemctl daemon-reload
  fi
  systemctl restart "$SERVICE"
  log "Restarted ${SERVICE}.service"
else
  chown -R 10001:10001 "$APP_DIR/data"
  cd "$APP_DIR"
  # Keep the https profile if Caddy is already running, otherwise app only.
  if docker ps --format '{{.Names}}' 2>/dev/null | grep -q '^agsoft-caddy$'; then
    docker compose --profile https up -d --build
  else
    docker compose up -d --build
  fi
  log "Rebuilt and restarted the compose stack"
fi

# ------------------------------ health check ------------------------------
ok=0
for _ in $(seq 1 25); do
  if curl -fsS -m 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
if [ "$ok" -eq 1 ]; then
  log "Healthy: $(curl -fsS -m 3 http://127.0.0.1:3000/api/health)"
else
  warn "App did not answer /api/health within 25s."
  if [ "$MODE" = "systemd" ]; then warn "Check: journalctl -u ${SERVICE} -n 80 --no-pager"; else warn "Check: cd $APP_DIR && docker compose logs --tail=80 app"; fi
  exit 1
fi
log "Rollback hint: restore data with  cp $BACKUP_DIR/store-<stamp>.json $APP_DIR/data/store.json  and restart."
