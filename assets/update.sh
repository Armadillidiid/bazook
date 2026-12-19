#!/bin/bash
set -euo pipefail

OPENCODE_USER="ubuntu"
OPENCODE_HOME="/home/ubuntu"
OPENCODE_BIN="/home/ubuntu/.opencode/bin/opencode"
SECRETS_FILE="/opt/opencode/secrets.env"
HEALTH_URL="http://127.0.0.1:49374/api/info"
HEALTH_ATTEMPTS=60
HEALTH_INTERVAL_SECONDS=2
TARGET_VERSION="${1:-}"

log() { echo "[update] $*"; }
fail() {
  echo "[update] ERROR: $*" >&2
  exit 1
}

if [ "$(id -u)" -ne 0 ]; then
  echo "usage: sudo $0 [target-version]" >&2
  fail "must run as root"
fi
if [ "$#" -gt 1 ]; then
  echo "usage: sudo $0 [target-version]" >&2
  fail "at most one target version may be provided"
fi
if [ -n "${TARGET_VERSION}" ] && ! [[ "${TARGET_VERSION}" =~ ^v?[0-9A-Za-z][0-9A-Za-z._+-]*$ ]]; then
  fail "invalid target version \"${TARGET_VERSION}\""
fi

as_ubuntu() {
  runuser -u ubuntu -- env \
    HOME=/home/ubuntu \
    USER=ubuntu \
    LOGNAME=ubuntu \
    SHELL=/bin/bash \
    XDG_CONFIG_HOME=/home/ubuntu/.config \
    XDG_STATE_HOME=/home/ubuntu/.local/state \
    XDG_DATA_HOME=/home/ubuntu/.local/share \
    XDG_CACHE_HOME=/home/ubuntu/.cache \
    PATH="/home/ubuntu/.opencode/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
    "$@"
}

opencode_version() {
  as_ubuntu "${OPENCODE_BIN}" --version \
    | head -n 1 | awk '{print $NF}' | tr -d '\r' | sed 's/^v//'
}

wait_for_health() {
  local password="$1"
  for attempt in $(seq 1 "${HEALTH_ATTEMPTS}"); do
    if curl -fsS --max-time 5 --user "opencode:${password}" "${HEALTH_URL}" >/dev/null 2>&1; then
      log "health check passed (attempt ${attempt}/${HEALTH_ATTEMPTS})"
      return 0
    fi
    sleep "${HEALTH_INTERVAL_SECONDS}"
  done
  echo "[update] ERROR: health check failed after $((HEALTH_ATTEMPTS * HEALTH_INTERVAL_SECONDS)) seconds" >&2
  return 1
}

[ -x "${OPENCODE_BIN}" ] || fail "OpenCode binary not found at ${OPENCODE_BIN}; run the bootstrap or install OpenCode as ${OPENCODE_USER}"
[ -f "${SECRETS_FILE}" ] || fail "missing ${SECRETS_FILE}; check: sudo systemctl status opencode-secrets.service"

OPENCODE_PASSWORD="$(awk '/^OPENCODE_PASSWORD=/{sub(/^OPENCODE_PASSWORD=/, ""); print; exit}' "${SECRETS_FILE}" | tr -d '\r')"
[ -n "${OPENCODE_PASSWORD}" ] || fail "password missing from ${SECRETS_FILE}"

current_version="$(opencode_version)"
log "current OpenCode ${current_version} installed at ${OPENCODE_BIN} (curl installer layout)"

log "upgrading OpenCode as ${OPENCODE_USER} (HOME=${OPENCODE_HOME})"
if [ -n "${TARGET_VERSION}" ]; then
  if ! as_ubuntu "${OPENCODE_BIN}" upgrade "${TARGET_VERSION}"; then
    fail "opencode upgrade failed; check network connectivity and retry, or run manual steps with sudo -iu ubuntu opencode upgrade"
  fi
else
  if ! as_ubuntu "${OPENCODE_BIN}" upgrade; then
    fail "opencode upgrade failed; check network connectivity and retry, or run manual steps with sudo -iu ubuntu opencode upgrade"
  fi
fi

[ -x "${OPENCODE_BIN}" ] || fail "OpenCode binary missing at ${OPENCODE_BIN} after upgrade"
updated_version="$(opencode_version)"
if [ -n "${TARGET_VERSION}" ]; then
  expected_version="${TARGET_VERSION#v}"
  if [ "${updated_version}" != "${expected_version}" ]; then
    fail "expected OpenCode ${expected_version} after upgrade but found ${updated_version}"
  fi
fi
log "OpenCode upgraded from ${current_version} to ${updated_version}"

log "restarting opencode.service"
if ! systemctl restart opencode.service; then
  systemctl status opencode.service --no-pager >&2 || true
  journalctl -u opencode.service -n 100 --no-pager >&2 || true
  fail "could not restart opencode.service; inspect logs with: sudo journalctl -u opencode.service -n 100 --no-pager"
fi

if ! wait_for_health "${OPENCODE_PASSWORD}"; then
  systemctl status opencode.service --no-pager >&2 || true
  journalctl -u opencode.service -n 100 --no-pager >&2 || true
  fail "opencode.service did not become healthy; inspect logs with: sudo journalctl -u opencode.service -f"
fi

log "update complete: OpenCode ${updated_version} is healthy at ${HEALTH_URL}"
