#!/bin/bash
set -euo pipefail

OPENCODE_USER="__OPENCODE_USER__"
OPENCODE_HOME="__OPENCODE_HOME__"
OPENCODE_BIN="__OPENCODE_BIN__"
SECRETS_FILE="__OPENCODE_SECRETS_PATH__"
TARGET_VERSION="${1:-}"

log() { echo "[update] $*"; }
fail() {
  echo "[update] ERROR: $*" >&2
  exit 1
}

source __OPENCODE_COMMON_SCRIPT__

health_check_passed() {
  local attempt="$1"
  local attempts="$2"
  log "health check passed (attempt ${attempt}/${attempts})"
}

health_check_failed() {
  local attempts="$1"
  local interval="$2"
  echo "[update] ERROR: health check failed after $((attempts * interval)) seconds" >&2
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

[ -x "${OPENCODE_BIN}" ] || fail "OpenCode binary not found at ${OPENCODE_BIN}; run the bootstrap or install OpenCode as ${OPENCODE_USER}"
[ -f "${SECRETS_FILE}" ] || fail "missing ${SECRETS_FILE}; check: sudo systemctl status opencode-secrets.service"

OPENCODE_PASSWORD="$(read_opencode_password "${SECRETS_FILE}")"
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
