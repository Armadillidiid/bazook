#!/bin/bash
# Shared OpenCode deployment helpers: inlined into bootstrap.sh and sourced by update.sh.

as_ubuntu() {
  runuser -u __OPENCODE_USER__ -- env \
    HOME=__OPENCODE_HOME__ \
    USER=__OPENCODE_USER__ \
    LOGNAME=__OPENCODE_USER__ \
    SHELL=/bin/bash \
    XDG_CONFIG_HOME=__OPENCODE_XDG_CONFIG_HOME__ \
    XDG_STATE_HOME=__OPENCODE_XDG_STATE_HOME__ \
    XDG_DATA_HOME=__OPENCODE_XDG_DATA_HOME__ \
    XDG_CACHE_HOME=__OPENCODE_XDG_CACHE_HOME__ \
    PATH="__OPENCODE_INSTALL_BIN_DIR__:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
    "$@"
}

opencode_version() {
  as_ubuntu "${OPENCODE_BIN}" --version \
    | head -n 1 | awk '{print $NF}' | tr -d '\r' | sed 's/^v//'
}

read_opencode_password() {
  local file="$1"
  awk '/^OPENCODE_PASSWORD=/{sub(/^OPENCODE_PASSWORD=/, ""); print; exit}' "${file}" | tr -d '\r'
}

HEALTH_URL="http://127.0.0.1:__OPENCODE_PORT__/api/info"
HEALTH_ATTEMPTS=60
HEALTH_INTERVAL_SECONDS=2

wait_for_health() {
  local password="$1"
  local attempts="${HEALTH_ATTEMPTS}"
  local interval="${HEALTH_INTERVAL_SECONDS}"
  for attempt in $(seq 1 "${attempts}"); do
    if curl -fsS --max-time 5 --user "opencode:${password}" "${HEALTH_URL}" >/dev/null 2>&1; then
      health_check_passed "${attempt}" "${attempts}"
      return 0
    fi
    sleep "${interval}"
  done
  health_check_failed "${attempts}" "${interval}"
  return 1
}
