#!/usr/bin/env bash
# install-famly.sh -- copy this FAMLY-Office repo into a Tails Persistent
# Storage folder and prepare it to run on every boot (GNOME autostart).
# Safe by default: rsync WITHOUT --delete; deletion only with --force.
set -euo pipefail

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
REPO_DIR=$(dirname -- "$SCRIPT_DIR")
DEST="/home/amnesia/Persistent/famly-office"
DO_BUILD=0
FORCE=0

usage() {
  cat <<'EOF'
Usage: install-famly.sh [OPTIONS]

Copy FAMLY-Office into a Tails Persistent Storage folder and prepare the
GNOME autostart launcher inside the destination.

Options:
  --repo DIR   Source repo (default: parent dir of this script's directory)
  --dest DIR   Destination (default: /home/amnesia/Persistent/famly-office)
  --build      Also run: pnpm install --frozen-lockfile &&
               pnpm --filter @workspace/family-office run build   (in DEST)
  --force      Allow overwriting an existing destination, using rsync
               --delete ONLY within DEST. Without --force, aborts if DEST
               exists and is non-empty. Prints DEST path + deletions first.
  --help       Show this help and exit 0.

Safety: .env / .env.local are NEVER copied. Secrets must be entered
on-device (the app's PIN gate + local storage) and never committed.
EOF
}

info() { printf '[install-famly] %s\n' "$*"; }
warn() { printf '[install-famly] WARNING: %s\n' "$*" >&2; }
die() { printf '[install-famly] ERROR: %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --help|-h) usage; exit 0 ;;
    --repo) [ $# -ge 2 ] || { echo "--repo needs a value" >&2; exit 2; }; REPO_DIR="$2"; shift 2 ;;
    --dest) [ $# -ge 2 ] || { echo "--dest needs a value" >&2; exit 2; }; DEST="$2"; shift 2 ;;
    --build) DO_BUILD=1; shift ;;
    --force) FORCE=1; shift ;;
    *) echo "Unknown argument: $1 (try --help)" >&2; exit 2 ;;
  esac
done

command -v rsync >/dev/null 2>&1 || die "rsync not found. Install it: sudo apt install rsync"
[ -d "$REPO_DIR" ] || die "repo dir does not exist: $REPO_DIR"
[ -n "$DEST" ] && [ "$DEST" != "/" ] || die "refusing unsafe --dest: '$DEST'"
# Refuse dest == repo, dest inside repo, or repo inside dest (rsync loops).
case "$DEST/" in
  "$REPO_DIR"/*) die "refusing --dest inside the repo: $DEST" ;;
esac
case "$REPO_DIR/" in
  "$DEST"/*) die "refusing --repo inside --dest: $REPO_DIR is under $DEST" ;;
esac

# Tails detection: /etc/tails-version or /usr/share/tails/
IN_TAILS=0
if [ -e /etc/tails-version ] || [ -d /usr/share/tails ]; then
  IN_TAILS=1
  info "detected: running inside Tails."
else
  warn "NOT running inside Tails (no /etc/tails-version or /usr/share/tails/)."
  warn "The default target $DEST only exists inside Tails (Persistent Storage, /home/amnesia/Persistent)."
  warn "Continuing anyway -- you likely want --dest pointing at a mounted Persistent volume or a test folder."
fi

# Secrets: never copy .env / .env.local (also excluded in rsync below).
SECRET_FILES=$(find "$REPO_DIR" -name '.env' -o -name '.env.local' 2>/dev/null | grep -v '/node_modules/' || true)
if [ -n "$SECRET_FILES" ]; then
  warn "refusing to copy secret files (excluded from rsync):"
  printf '%s\n' "$SECRET_FILES" >&2
  warn "Secrets must be entered on-device (PIN gate + local storage); never commit or copy .env files."
fi

# Existing-destination guard.
if [ -e "$DEST" ] && [ -n "$(ls -A "$DEST" 2>/dev/null)" ]; then
  if [ "$FORCE" -ne 1 ]; then
    die "destination exists and is non-empty: $DEST -- pass --force to overwrite (rsync --delete within DEST only)."
  fi
  info "--force given: existing destination will be synced with --delete inside: $DEST"
  info "top-level entries currently in DEST:"
  ls -A "$DEST" | sed 's/^/  /' || true
fi

RSYNC_EXCLUDES=(
  --exclude 'node_modules/'
  --exclude '.git/'
  --exclude 'dist/'
  --exclude '.vercel/'
  --exclude '*.tsbuildinfo'
  --exclude '.env'
  --exclude '.env.local'
  --exclude 'state.json'
  --exclude 'verify-report*.json'
)

mkdir -p "$DEST"

if [ "$FORCE" -eq 1 ]; then
  info "previewing deletions (--force => rsync --delete, scoped to DEST only: $DEST)"
  DELETIONS=$(rsync -a --dry-run --delete --itemize-changes "${RSYNC_EXCLUDES[@]}" "$REPO_DIR/" "$DEST/" 2>/dev/null | grep -E '^\*deleting' | sed 's/^\*deleting[[:space:]]*//' || true)
  # Map rsync's relative deletion paths back to absolute paths under DEST.
  if [ -n "$DELETIONS" ]; then
    DELETIONS=$(printf '%s\n' "$DELETIONS" | sed "s|^|$DEST/|")
  fi
  if [ -n "$DELETIONS" ]; then
    info "entries that WOULD be removed from $DEST:"
    printf '%s\n' "$DELETIONS"
  else
    info "no deletions would occur in $DEST."
  fi
  info "rsyncing (with --delete, DEST only) $REPO_DIR/ -> $DEST/"
  rsync -a --delete "${RSYNC_EXCLUDES[@]}" "$REPO_DIR/" "$DEST/"
else
  info "rsyncing (NO --delete) $REPO_DIR/ -> $DEST/"
  rsync -a "${RSYNC_EXCLUDES[@]}" "$REPO_DIR/" "$DEST/"
fi
info "copy complete."

# Belt-and-braces: verify no secret file landed in DEST.
if [ -e "$DEST/.env" ] || [ -e "$DEST/.env.local" ]; then
  die "a secret file appeared in DEST ($DEST/.env*) -- aborting. Remove it manually; do not commit secrets."
fi

# Launcher files written INTO THE DESTINATION (never a root systemd unit).
mkdir -p "$DEST/scripts"
cat > "$DEST/scripts/tails-finsec-launch.sh" <<LAUNCH_EOF
#!/usr/bin/env bash
# tails-finsec-launch.sh -- start FAMLY-Office preview on 127.0.0.1:5180
# and open it in Tor Browser. Generated by install-famly.sh.
set -euo pipefail
APP_DIR="$DEST"
cd "\$APP_DIR"
if [ ! -d artifacts/family-office/node_modules ] && command -v pnpm >/dev/null 2>&1; then
  echo "[finsec] installing dependencies (first boot)..." >&2
  pnpm install --frozen-lockfile >&2
fi
if [ -d artifacts/family-office/dist ]; then
  pnpm --filter @workspace/family-office exec vite preview --host 127.0.0.1 --port 5180 &
else
  echo "[finsec] no dist/ build found; starting dev server instead." >&2
  pnpm --filter @workspace/family-office exec vite --host 127.0.0.1 --port 5180 &
fi
SERVER_PID=\$!
trap 'kill \$SERVER_PID >/dev/null 2>&1 || true' EXIT
for i in \$(seq 1 30); do
  curl -fsS http://127.0.0.1:5180/ >/dev/null 2>&1 && break
  sleep 1
done
if command -v torbrowser-launcher >/dev/null 2>&1; then
  torbrowser-launcher http://127.0.0.1:5180/ >/dev/null 2>&1 &
else
  xdg-open http://127.0.0.1:5180/ >/dev/null 2>&1 || true
fi
wait \$SERVER_PID
LAUNCH_EOF
chmod 0755 "$DEST/scripts/tails-finsec-launch.sh"

cat > "$DEST/scripts/tails-finsec-autostart.desktop" <<DESKTOP_EOF
[Desktop Entry]
Type=Application
Name=FINSEC Family Office
Comment=Launch the FINSEC FAMLY-Office preview server
Exec=$DEST/scripts/tails-finsec-launch.sh
Icon=famly-office
Terminal=false
Hidden=false
X-GNOME-Autostart-enabled=true
DESKTOP_EOF
chmod 0644 "$DEST/scripts/tails-finsec-autostart.desktop"
info "wrote $DEST/scripts/tails-finsec-launch.sh and $DEST/scripts/tails-finsec-autostart.desktop"

if [ "$DO_BUILD" -eq 1 ]; then
  command -v pnpm >/dev/null 2>&1 || die "--build needs pnpm (Corepack: corepack enable; corepack prepare pnpm@9.15.9 --activate)"
  info "running in DEST: pnpm install --frozen-lockfile"
  if (cd "$DEST" && pnpm install --frozen-lockfile); then
    info "pnpm install exit code: 0"
  else
    rc=$?; die "pnpm install --frozen-lockfile FAILED in $DEST (exit code $rc)"
  fi
  info "running in DEST: pnpm --filter @workspace/family-office run build"
  if (cd "$DEST" && pnpm --filter @workspace/family-office run build); then
    info "pnpm build exit code: 0"
  else
    rc=$?; die "pnpm --filter @workspace/family-office run build FAILED in $DEST (exit code $rc)"
  fi
fi

[ "$IN_TAILS" -eq 1 ] || warn "you are NOT inside Tails: $DEST is a plain folder here; inside Tails it must be the Persistent Storage path."

cat <<CHECKLIST
[install-famly] Done. User checklist:
  1. Boot Tails and unlock Persistent Storage.
  2. Enable the persistent-folder / "Debian Packages" feature
     (Tails 7.19 renamed "Additional Software" to "Debian Packages").
  3. Copy $DEST/scripts/tails-finsec-autostart.desktop into
     ~/.config/autostart/  (i.e. /home/amnesia/.config/autostart/)
     -- or just run $DEST/scripts/tails-finsec-launch.sh manually.
  4. Reboot, unlock Persistent Storage again, and verify:
     http://127.0.0.1:5180/ opens in Tor Browser.
  Remember: secrets (.env) are never copied -- enter them on-device only.
CHECKLIST
