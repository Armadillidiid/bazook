#!/bin/bash
set -euo pipefail
exec > >(tee -a /var/log/opencode-bootstrap.log) 2>&1
echo "[bootstrap] start $(date -u +%FT%TZ) host=__HOSTNAME__"

export DEBIAN_FRONTEND=noninteractive
apt_get() { apt-get -o DPkg::Lock::Timeout=300 "$@"; }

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
  as_ubuntu /home/ubuntu/.opencode/bin/opencode --version \
    | head -n 1 | awk '{print $NF}' | tr -d '\r' | sed 's/^v//'
}

wait_for_health() {
  local password="$1"
  local attempts=60
  for attempt in $(seq 1 "${attempts}"); do
    if curl -fsS --max-time 5 --user "opencode:${password}" http://127.0.0.1:49374/api/info >/dev/null 2>&1; then
      echo "[bootstrap] OpenCode health check passed (attempt ${attempt}/${attempts})"
      return 0
    fi
    sleep 2
  done
  echo "[bootstrap] OpenCode health check failed after $((attempts * 2)) seconds" >&2
  return 1
}

echo "[bootstrap] configuring persistent swap"
SWAPFILE=/swapfile
SWAP_SIZE=2G
if [ ! -f "${SWAPFILE}" ]; then
  if ! fallocate -l "${SWAP_SIZE}" "${SWAPFILE}"; then
    echo "[bootstrap] fallocate failed, falling back to dd for ${SWAPFILE}"
    rm -f "${SWAPFILE}"
    dd if=/dev/zero of="${SWAPFILE}" bs=1M count=2048 status=none
  fi
  chmod 600 "${SWAPFILE}"
  mkswap "${SWAPFILE}"
fi
if ! swapon --show=NAME --noheadings 2>/dev/null | grep -Fxq "${SWAPFILE}"; then
  swapon "${SWAPFILE}"
fi
if ! grep -q "^${SWAPFILE}[[:space:]]" /etc/fstab; then
  echo "${SWAPFILE} none swap sw 0 0" >> /etc/fstab
fi

apt_get update -y
apt_get install -y ca-certificates curl unzip openssl
echo "[bootstrap] installing baseline toolchain"
apt_get install -y git build-essential python3 jq ripgrep libstdc++6 libgcc-s1
echo "[bootstrap] installing sqlite3 and cron for nightly backups"
apt_get install -y sqlite3 cron

echo "[bootstrap] installing Caddy from the official package repository"
apt_get install -y debian-keyring debian-archive-keyring apt-transport-https gnupg
if [ ! -f /usr/share/keyrings/caddy-stable-archive-keyring.gpg ]; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
fi
chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg
if [ ! -f /etc/apt/sources.list.d/caddy-stable.list ]; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    > /etc/apt/sources.list.d/caddy-stable.list
fi
chmod o+r /etc/apt/sources.list.d/caddy-stable.list
apt_get update -y
apt_get install -y caddy
# The package may start with its default site; keep Caddy stopped until the
# configured Caddyfile is in place and OpenCode is healthy on loopback.
systemctl stop caddy.service >/dev/null 2>&1 || true

if ! command -v aws >/dev/null 2>&1; then
  awscli_tmp="$(mktemp -d)"
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" -o "${awscli_tmp}/awscliv2.zip"
  unzip -q "${awscli_tmp}/awscliv2.zip" -d "${awscli_tmp}"
  "${awscli_tmp}/aws/install"
  rm -rf "${awscli_tmp}"
fi

if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || true)" != "24" ]; then
  echo "[bootstrap] installing Node.js 24"
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt_get install -y nodejs
fi
if ! command -v pnpm >/dev/null 2>&1 || [ "$(pnpm --version 2>/dev/null || true)" != "11.24.0" ]; then
  echo "[bootstrap] installing pnpm 11.24.0"
  npm install --global pnpm@11.24.0
fi

install -d -m 0755 /opt/opencode /opt/opencode/bin
install -d -m 0700 /opt/opencode/backups
if [ ! -e /var/log/opencode-backup.log ]; then
  install -m 0640 /dev/null /var/log/opencode-backup.log
else
  chmod 0640 /var/log/opencode-backup.log
fi
chown root:root /opt/opencode/backups /var/log/opencode-backup.log
install -d -m 0755 -o ubuntu -g ubuntu /home/ubuntu/workspace
chown ubuntu:ubuntu /home/ubuntu/workspace

for profile in .profile .bashrc; do
  profile_path="/home/ubuntu/${profile}"
  if [ ! -f "${profile_path}" ]; then
    install -m 0644 -o ubuntu -g ubuntu /dev/null "${profile_path}"
  fi
  if ! grep -Fq '.opencode/bin' "${profile_path}"; then
    printf '\n# OpenCode CLI\nexport PATH="$HOME/.opencode/bin:$PATH"\n' >> "${profile_path}"
    chown ubuntu:ubuntu "${profile_path}"
  fi
done

echo "[bootstrap] installing OpenCode __OPENCODE_VERSION__ from the official installer"
installer_tmp="$(mktemp /tmp/opencode-install.XXXXXX.sh)"
curl -fsSL https://opencode.ai/v2/install -o "${installer_tmp}"
chmod 0644 "${installer_tmp}"
as_ubuntu bash "${installer_tmp}" --version "__OPENCODE_VERSION__" --no-modify-path
rm -f "${installer_tmp}"

opencode_bin="/home/ubuntu/.opencode/bin/opencode"
if [ ! -x "${opencode_bin}" ]; then
  echo "[bootstrap] OpenCode binary missing at ${opencode_bin}" >&2
  exit 1
fi
installed_version="$(opencode_version)"
if [ "${installed_version}" != "__OPENCODE_VERSION__" ]; then
  echo "[bootstrap] expected OpenCode __OPENCODE_VERSION__ but found ${installed_version}" >&2
  exit 1
fi
echo "[bootstrap] OpenCode ${installed_version} installed at ${opencode_bin}"

# __FILES__

echo "[bootstrap] validating Caddy configuration"
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile

systemctl daemon-reload
systemctl enable opencode-secrets.service
systemctl enable opencode.service
systemctl start opencode-secrets.service

echo "[bootstrap] reading fetched OpenCode password"
OPENCODE_PASSWORD="$(awk '/^OPENCODE_PASSWORD=/{sub(/^OPENCODE_PASSWORD=/, ""); print; exit}' /opt/opencode/secrets.env | tr -d '\r')"
if [ -z "${OPENCODE_PASSWORD}" ]; then
  echo "[bootstrap] password missing from /opt/opencode/secrets.env" >&2
  exit 1
fi

echo "[bootstrap] initializing managed service configuration as ubuntu"
as_ubuntu "${opencode_bin}" service set hostname 127.0.0.1
as_ubuntu "${opencode_bin}" service set port 49374
as_ubuntu "${opencode_bin}" service set password "${OPENCODE_PASSWORD}"

echo "[bootstrap] starting OpenCode managed service"
if systemctl is-active --quiet opencode.service; then
  systemctl restart opencode.service
else
  systemctl start opencode.service
fi
if ! wait_for_health "${OPENCODE_PASSWORD}"; then
  systemctl status opencode.service --no-pager >&2 || true
  journalctl -u opencode.service -n 100 --no-pager >&2 || true
  exit 1
fi

echo "[bootstrap] enabling and starting Caddy"
systemctl enable caddy.service
if systemctl is-active --quiet caddy.service; then
  systemctl reload caddy.service
else
  systemctl start caddy.service
fi
if ! systemctl is-active --quiet caddy.service; then
  systemctl status caddy.service --no-pager >&2 || true
  journalctl -u caddy.service -n 100 --no-pager >&2 || true
  exit 1
fi

echo "[bootstrap] enabling and restarting cron for nightly backups"
systemctl enable cron.service
systemctl restart cron.service

echo "[bootstrap] complete $(date -u +%FT%TZ) host=__HOSTNAME__"
