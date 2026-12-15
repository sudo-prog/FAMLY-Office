#!/usr/bin/env bash
# build-tails-iso.sh -- build a custom Tails ISO/USB image with the FINSEC
# FAMLY-Office launcher baked in, using the OFFICIAL Tails build system.
#
# VERIFIED FACTS (tails.net, Tails 7.19, 2026-12-16):
#   * Official build = host deps + KVM + `rake build` in a clone of
#     https://gitlab.tails.net/tails/tails.git (branch `stable`).
#     It is NOT live-build/debootstrap and NOT `rake iso`.
#   * Tor Browser, LibreOffice and Calculator already ship with Tails --
#     this script NEVER apt-get installs them (nor live-build/debootstrap).
#   * Tails 7.19 desktop is GNOME 48 (not XFCE).
#   * Session user is `amnesia`, home /home/amnesia.
set -euo pipefail

WORKDIR="./tails-build"
BRANCH="stable"
ARTIFACT_DIR="./tails-build/artifacts"
NO_BUILD=0
ASSUME_YES=0

usage() {
  cat <<'EOF'
Usage: build-tails-iso.sh [OPTIONS]

Build a custom Tails ISO/USB image (official `rake build`) with the FINSEC
FAMLY-Office launcher installed via a chroot_local-hooks customisation.

Options:
  --workdir DIR       Clone/build work directory (default: ./tails-build)
  --branch BRANCH     Tails git branch to check out (default: stable)
  --artifact-dir DIR  Where rake build writes images (default: ./tails-build/artifacts)
  --no-build          Only clone + apply hooks; skip the 1h+ build.
                      Preflight failures are then reported loudly but do not
                      abort, because KVM/disk for a build are not needed to clone.
  --yes               Skip interactive confirmations.
  --help              Show this help and exit 0.

Environment:
  TAILS_BUILD_OPTIONS  Passed through to the build environment unchanged.

Host requirements (Debian Trixie+): >=1.5 GiB RAM, 20 GB in $HOME,
5 GB in /tmp, 5-20 GB in /var/lib, KVM enabled.
  sudo apt install psmisc git dpkg-dev rake libvirt-daemon-system dnsmasq-base ebtables faketime jq pigz qemu-system-x86 qemu-utils vagrant vagrant-libvirt vmdb2
  sudo adduser "$USER" kvm libvirt libvirt-qemu   # then log out/in

Outputs (in --artifact-dir): tails-*.usb and tails-*.iso (sha256summed at end).
EOF
}

info() { printf '[build-tails-iso] %s\n' "$*"; }
warn() { printf '[build-tails-iso] WARNING: %s\n' "$*" >&2; }
fail_preflight() { printf '[build-tails-iso] PREFLIGHT FAIL: %s\n' "$*" >&2; }

while [ $# -gt 0 ]; do
  case "$1" in
    --help|-h) usage; exit 0 ;;
    --workdir) [ $# -ge 2 ] || { echo "--workdir needs a value" >&2; exit 2; }; WORKDIR="$2"; shift 2 ;;
    --branch) [ $# -ge 2 ] || { echo "--branch needs a value" >&2; exit 2; }; BRANCH="$2"; shift 2 ;;
    --artifact-dir) [ $# -ge 2 ] || { echo "--artifact-dir needs a value" >&2; exit 2; }; ARTIFACT_DIR="$2"; shift 2 ;;
    --no-build) NO_BUILD=1; shift ;;
    --yes) ASSUME_YES=1; shift ;;
    *) echo "Unknown argument: $1 (try --help)" >&2; exit 2 ;;
  esac
done

[ -n "$WORKDIR" ] && [ -n "$BRANCH" ] && [ -n "$ARTIFACT_DIR" ] || { echo "Empty --workdir/--branch/--artifact-dir" >&2; exit 2; }

TAILS_DIR="$WORKDIR/tails"
HOOK_DIR="$TAILS_DIR/config/chroot_local-hooks"
HOOK_FILE="$HOOK_DIR/99-finsec-launcher"
MIN_DISK_BYTES=$((30 * 1024 * 1024 * 1024))   # 30 GiB

# ---------------------------------------------------------------- preflight
preflight() {
  local failures=0

  # OS: must be Debian Trixie (13) or newer.
  if [ -r /etc/os-release ]; then
    # shellcheck disable=SC1091
    local os_id="" os_ver="" os_codename=""
    os_id=$(grep -E '^ID=' /etc/os-release | head -n1 | cut -d= -f2- | tr -d '"' || true)
    os_ver=$(grep -E '^VERSION_ID=' /etc/os-release | head -n1 | cut -d= -f2- | tr -d '"' || true)
    os_codename=$(grep -E '^VERSION_CODENAME=' /etc/os-release | head -n1 | cut -d= -f2- | tr -d '"' || true)
    local major="${os_ver%%.*}"
    local is_trixie_plus=0
    case "$os_codename" in
      trixie|forky|sid) is_trixie_plus=1 ;;
    esac
    if [ "$is_trixie_plus" -eq 0 ] && [ "$os_id" = "debian" ] && [ -n "$major" ] && [ "$major" -ge 13 ] 2>/dev/null; then
      is_trixie_plus=1
    fi
    if [ "$is_trixie_plus" -eq 0 ]; then
      fail_preflight "host is not Debian Trixie+ (ID=$os_id VERSION_ID=$os_ver CODENAME=$os_codename). The official Tails build requires a Debian Trixie+ host."
      failures=$((failures + 1))
    fi
  else
    fail_preflight "/etc/os-release not readable; cannot verify Debian Trixie+ host."
    failures=$((failures + 1))
  fi

  # KVM
  if [ ! -e /dev/kvm ]; then
    fail_preflight "/dev/kvm missing: KVM is not available. Enable virtualisation (VT-x/AMD-V) in firmware and make sure kvm_intel/kvm_amd is loaded."
    failures=$((failures + 1))
  fi

  # Required tools
  local tool
  for tool in git rake vagrant; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      fail_preflight "required tool missing: $tool"
      failures=$((failures + 1))
    fi
  done

  # Disk: workdir must have >= 30 GiB free; /tmp >= 5 GiB free.
  mkdir -p "$WORKDIR" "$ARTIFACT_DIR"
  local avail_work avail_tmp
  avail_work=$(df -PB1 "$WORKDIR" | awk 'NR==2{print $4}')
  avail_tmp=$(df -PB1 /tmp | awk 'NR==2{print $4}')
  info "free disk: workdir=$avail_work bytes, /tmp=$avail_tmp bytes (need >= $MIN_DISK_BYTES in workdir)"
  if [ -n "$avail_work" ] && [ "$avail_work" -lt "$MIN_DISK_BYTES" ]; then
    fail_preflight "free disk in workdir '$WORKDIR' is below 30 GB (available: $avail_work bytes). Free space or pick a larger --workdir."
    failures=$((failures + 1))
  fi
  if [ -n "$avail_tmp" ] && [ "$avail_tmp" -lt $((5 * 1024 * 1024 * 1024)) ]; then
    fail_preflight "free disk in /tmp is below 5 GB (available: $avail_tmp bytes)."
    failures=$((failures + 1))
  fi

  if [ "$failures" -gt 0 ]; then
    cat >&2 <<'EOF'
[build-tails-iso] To fix preflight failures, install the official host deps:
  sudo apt install psmisc git dpkg-dev rake libvirt-daemon-system dnsmasq-base ebtables faketime jq pigz qemu-system-x86 qemu-utils vagrant vagrant-libvirt vmdb2
  sudo adduser "$USER" kvm libvirt libvirt-qemu
  # then log out and back in so the new groups apply; enable KVM in firmware.
EOF
    if [ "$NO_BUILD" -eq 1 ]; then
      warn "continuing anyway because --no-build was passed (clone + hooks only; KVM/build disk are not needed for that). A real build WILL fail until the above is fixed."
    else
      printf '[build-tails-iso] Aborting before build due to %s preflight failure(s). Use --no-build to clone + apply hooks only.\n' "$failures" >&2
      exit 1
    fi
  else
    info "preflight OK (Debian Trixie+, KVM present, tools present, disk sufficient)."
  fi
}

# ------------------------------------------------------------------- hooks
write_hook() {
  mkdir -p "$HOOK_DIR"
  cat > "$HOOK_FILE" <<'HOOK_EOF'
#!/bin/sh
# 99-finsec-launcher -- chroot_local-hooks customisation baked into the image.
# Runs as root inside the Tails chroot during the build. Idempotent:
# mkdir -p + install -m throughout, safe to re-run.
# NOTE: Tor Browser, LibreOffice and Calculator already ship with Tails.
# Do NOT apt-get install tor-browser-launcher / libreoffice / calculator here,
# and never install live-build/debootstrap -- the official build is `rake build`.
set -eu

mkdir -p /usr/local/bin /etc/skel/.config/autostart \
         /usr/share/icons/hicolor/scalable/apps /usr/share/famly-office

# 1. FINSEC launcher wrapper -------------------------------------------------
cat > /tmp/finsec-launcher <<'LAUNCHER_EOF'
#!/bin/sh
# finsec-launcher: start the FAMLY-Office preview server if the app is
# installed in Persistent Storage; otherwise open the launcher HTML.
set -eu
APP_DIR="/home/amnesia/Persistent/famly-office"
if [ -x "$APP_DIR/scripts/tails-finsec-launch.sh" ]; then
  exec "$APP_DIR/scripts/tails-finsec-launch.sh"
fi
for launcher in /usr/share/famly-office/launcher.html \
                "$APP_DIR/launcher.html"; do
  if [ -f "$launcher" ]; then
    exec xdg-open "$launcher" >/dev/null 2>&1 || true
    exit 0
  fi
done
xdg-open "https://tails.net/" >/dev/null 2>&1 || true
LAUNCHER_EOF
install -m 0755 /tmp/finsec-launcher /usr/local/bin/finsec-launcher

# Fallback launcher HTML (opened when the app is not in Persistent Storage).
cat > /tmp/launcher.html <<'HTML_EOF'
<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>FINSEC Family Office</title></head><body>
<h1>FINSEC Family Office</h1>
<p>Unlock Persistent Storage and install FAMLY-Office with
<code>scripts/install-famly.sh</code>, then reboot and sign in again.</p>
</body></html>
HTML_EOF
install -m 0644 /tmp/launcher.html /usr/share/famly-office/launcher.html

# 2. GNOME autostart entry (GNOME 48 in Tails 7.19; NOT XFCE, NOT a systemd unit)
cat > /tmp/finsec-launcher.desktop <<'DESKTOP_EOF'
[Desktop Entry]
Type=Application
Name=FINSEC Family Office
Comment=Launch the FINSEC FAMLY-Office preview server
Exec=/usr/local/bin/finsec-launcher
Icon=finsec-launcher
Terminal=false
Hidden=false
X-GNOME-Autostart-enabled=true
DESKTOP_EOF
install -m 0644 /tmp/finsec-launcher.desktop \
  /etc/skel/.config/autostart/finsec-launcher.desktop

# 3. Icons -------------------------------------------------------------------
cat > /tmp/finsec-launcher.svg <<'SVG_EOF'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="10" fill="#1b2a4a"/>
  <text x="32" y="42" font-family="sans-serif" font-size="24" fill="#ffffff"
        text-anchor="middle">F</text>
</svg>
SVG_EOF
install -m 0644 /tmp/finsec-launcher.svg \
  /usr/share/icons/hicolor/scalable/apps/finsec-launcher.svg
install -m 0644 /tmp/finsec-launcher.svg \
  /usr/share/icons/hicolor/scalable/apps/famly-office.svg

rm -f /tmp/finsec-launcher /tmp/launcher.html \
      /tmp/finsec-launcher.desktop /tmp/finsec-launcher.svg
HOOK_EOF
  chmod 0755 "$HOOK_FILE"
  info "wrote hook: $HOOK_FILE"
}

# -------------------------------------------------------------------- main
info "workdir=$WORKDIR branch=$BRANCH artifact-dir=$ARTIFACT_DIR no-build=$NO_BUILD"
preflight

mkdir -p "$WORKDIR" "$ARTIFACT_DIR"

if [ -d "$TAILS_DIR/.git" ]; then
  info "existing Tails clone found at $TAILS_DIR -- NOT re-cloning; continuing with it."
  # Bounded network ops: a slow/unreachable remote must not hang the run forever.
  timeout "${GIT_TIMEOUT:-600}" git -C "$TAILS_DIR" fetch --quiet origin "$BRANCH" \
    || warn "git fetch of $BRANCH failed or timed out; continuing with local clone."
  git -C "$TAILS_DIR" checkout "$BRANCH" || { warn "checkout of $BRANCH failed in existing clone"; exit 1; }
elif [ -e "$TAILS_DIR" ] && [ -n "$(ls -A "$TAILS_DIR" 2>/dev/null)" ]; then
  echo "Refusing to overwrite non-git directory: $TAILS_DIR" >&2
  echo "Move it aside or pick another --workdir." >&2
  exit 1
else
  info "cloning official Tails source (gitlab.tails.net, full history -- no --depth)..."
  info "note: the Tails repo is large (~1 GB+); this can take several minutes."
  # Bounded so a stalled network fails loudly instead of hanging forever.
  if ! timeout "${GIT_TIMEOUT:-1800}" git clone https://gitlab.tails.net/tails/tails.git "$TAILS_DIR"; then
    echo "[build-tails-iso] ERROR: clone failed or timed out after ${GIT_TIMEOUT:-1800}s." >&2
    echo "The Tails repo is large; retry with a longer timeout, e.g. GIT_TIMEOUT=3600," >&2
    echo "or clone manually first and re-run this script (it will reuse the clone)." >&2
    rm -rf "$TAILS_DIR"
    exit 1
  fi
  git -C "$TAILS_DIR" checkout "$BRANCH"
fi

info "git submodule update --init (idempotent)..."
timeout "${GIT_TIMEOUT:-1800}" git -C "$TAILS_DIR" submodule update --init \
  || { echo "[build-tails-iso] ERROR: submodule update failed or timed out." >&2; exit 1; }

write_hook

if [ "$NO_BUILD" -eq 1 ]; then
  info "--no-build: clone + hooks done. Hook is at: $HOOK_FILE"
  info "To build later: bash scripts/build-tails-iso.sh --workdir '$WORKDIR' --branch '$BRANCH' --artifact-dir '$ARTIFACT_DIR' --yes"
  exit 0
fi

cat <<EOF
[build-tails-iso] About to run the FULL Tails build:
  * Host needs Debian Trixie+, KVM, >=1.5 GiB RAM (more recommended: 8 GiB+),
    20 GB in \$HOME, 5 GB in /tmp, 5-20 GB in /var/lib (>=30 GB free in workdir).
  * Expected time: 1 hour or more. Expected outputs in $ARTIFACT_DIR:
      tails-*.usb and tails-*.iso
EOF
if [ "$ASSUME_YES" -ne 1 ]; then
  printf 'Type YES to start the build: '
  read -r reply
  [ "$reply" = "YES" ] || { info "aborted by user (no build started)."; exit 0; }
fi

mkdir -p "$ARTIFACT_DIR"
cd "$TAILS_DIR"
export ARTIFACTS="$ARTIFACT_DIR"
[ -n "${TAILS_BUILD_OPTIONS:-}" ] && export TAILS_BUILD_OPTIONS
info "rake build (ARTIFACTS=$ARTIFACT_DIR)..."
rake build
info "rake vm:halt..."
rake vm:halt || warn "rake vm:halt returned non-zero; continuing to checksum images."

cd - >/dev/null 2>&1 || cd "$WORKDIR"
info "expected outputs: $ARTIFACT_DIR/tails-*.usb and $ARTIFACT_DIR/tails-*.iso"
found=0
for img in "$ARTIFACT_DIR"/tails-*.usb "$ARTIFACT_DIR"/tails-*.iso; do
  [ -e "$img" ] || continue
  found=1
  sha256sum "$img"
done
[ "$found" -eq 1 ] || warn "no tails-*.usb / tails-*.iso found in $ARTIFACT_DIR after build -- check rake output."
info "done."
