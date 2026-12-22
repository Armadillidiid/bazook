#!/bin/bash
set -euo pipefail
exec > >(tee -a __OPENCODE_BOOTSTRAP_LOG__) 2>&1
echo "[bootstrap] start $(date -u +%FT%TZ) host=__HOSTNAME__"

export DEBIAN_FRONTEND=noninteractive
apt_get() { apt-get -o DPkg::Lock::Timeout=300 "$@"; }

# __COMMON_HELPERS__

health_check_passed() {
  local attempt="$1"
  local attempts="$2"
  echo "[bootstrap] OpenCode health check passed (attempt ${attempt}/${attempts})"
}

health_check_failed() {
  local attempts="$1"
  local interval="$2"
  echo "[bootstrap] OpenCode health check failed after $((attempts * interval)) seconds" >&2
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

echo "[bootstrap] adding package repositories for Caddy, Docker, and GitHub CLI"
apt_get install -y debian-keyring debian-archive-keyring apt-transport-https gnupg
install -d -m 0755 /etc/apt/keyrings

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

if [ ! -f /etc/apt/keyrings/docker.asc ]; then
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
fi
chmod a+r /etc/apt/keyrings/docker.asc
if [ ! -f /etc/apt/sources.list.d/docker.list ]; then
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${VERSION_CODENAME}") stable" \
    > /etc/apt/sources.list.d/docker.list
fi
chmod o+r /etc/apt/sources.list.d/docker.list

if [ ! -f /etc/apt/keyrings/githubcli-archive-keyring.gpg ]; then
  curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
    | gpg --dearmor --yes -o /etc/apt/keyrings/githubcli-archive-keyring.gpg
fi
chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg
if [ ! -f /etc/apt/sources.list.d/github-cli.list ]; then
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
    > /etc/apt/sources.list.d/github-cli.list
fi
chmod go+r /etc/apt/sources.list.d/github-cli.list

apt_get update -y
echo "[bootstrap] installing Caddy from the official package repository"
apt_get install -y caddy
# The package may start with its default site; keep Caddy stopped until the
# configured Caddyfile is in place and OpenCode is healthy on loopback.
systemctl stop caddy.service >/dev/null 2>&1 || true

echo "[bootstrap] installing Docker Engine and Compose plugin"
apt_get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker.service
usermod -aG docker __OPENCODE_USER__

echo "[bootstrap] installing GitHub CLI"
apt_get install -y gh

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

install -d -m 0755 __OPENCODE_BASE_DIR__ __OPENCODE_BIN_DIR__
install -d -m 0700 __OPENCODE_BACKUP_DIR__
if [ ! -e __OPENCODE_BACKUP_LOG__ ]; then
  install -m 0640 /dev/null __OPENCODE_BACKUP_LOG__
else
  chmod 0640 __OPENCODE_BACKUP_LOG__
fi
chown root:root __OPENCODE_BACKUP_DIR__ __OPENCODE_BACKUP_LOG__
install -d -m 0755 -o __OPENCODE_USER__ -g __OPENCODE_USER__ __OPENCODE_WORKSPACE__
chown __OPENCODE_USER__:__OPENCODE_USER__ __OPENCODE_WORKSPACE__

for profile in .profile .bashrc; do
  profile_path="__OPENCODE_HOME__/${profile}"
  if [ ! -f "${profile_path}" ]; then
    install -m 0644 -o __OPENCODE_USER__ -g __OPENCODE_USER__ /dev/null "${profile_path}"
  fi
  if ! grep -Fq '.opencode/bin' "${profile_path}"; then
    printf '\n# OpenCode CLI\nexport PATH="$HOME/.opencode/bin:$PATH"\n' >> "${profile_path}"
    chown __OPENCODE_USER__:__OPENCODE_USER__ "${profile_path}"
  fi
done

echo "[bootstrap] installing OpenCode __OPENCODE_VERSION__ from the official installer"
installer_tmp="$(mktemp /tmp/opencode-install.XXXXXX.sh)"
curl -fsSL https://opencode.ai/v2/install -o "${installer_tmp}"
chmod 0644 "${installer_tmp}"
as_ubuntu bash "${installer_tmp}" --version "__OPENCODE_VERSION__" --no-modify-path
rm -f "${installer_tmp}"

opencode_bin="__OPENCODE_BIN__"
OPENCODE_BIN="${opencode_bin}"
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
caddy validate --config __CADDYFILE_PATH__ --adapter caddyfile

systemctl daemon-reload
systemctl enable opencode-secrets.service
systemctl enable opencode.service
systemctl start opencode-secrets.service

echo "[bootstrap] reading fetched OpenCode password"
OPENCODE_PASSWORD="$(read_opencode_password "__OPENCODE_SECRETS_PATH__")"
if [ -z "${OPENCODE_PASSWORD}" ]; then
  echo "[bootstrap] password missing from __OPENCODE_SECRETS_PATH__" >&2
  exit 1
fi

echo "[bootstrap] initializing managed service configuration as ubuntu"
as_ubuntu "${opencode_bin}" service set hostname 127.0.0.1
as_ubuntu "${opencode_bin}" service set port __OPENCODE_PORT__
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
