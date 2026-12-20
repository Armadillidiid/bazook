/**
 * Single source of deployment identity and installed paths shared by the CDK
 * stack, user-data tokens, and shell assets. Files under assets/ must reference
 * tokens (for example __OPENCODE_PORT__) instead of hardcoding these values so
 * template.ts remains the only injection point.
 */
const OPENCODE_USER = "ubuntu";
const OPENCODE_HOME = `/home/${OPENCODE_USER}`;
const OPENCODE_XDG_CONFIG_HOME = `${OPENCODE_HOME}/.config`;
const OPENCODE_XDG_STATE_HOME = `${OPENCODE_HOME}/.local/state`;
const OPENCODE_XDG_DATA_HOME = `${OPENCODE_HOME}/.local/share`;
const OPENCODE_XDG_CACHE_HOME = `${OPENCODE_HOME}/.cache`;
const OPENCODE_INSTALL_DIR = `${OPENCODE_HOME}/.opencode`;
const OPENCODE_INSTALL_BIN_DIR = `${OPENCODE_INSTALL_DIR}/bin`;
const OPENCODE_BASE_DIR = "/opt/opencode";
const OPENCODE_BIN_DIR = `${OPENCODE_BASE_DIR}/bin`;

/**
 * Deployment identity and filesystem contract: OpenCode's loopback port, the
 * ubuntu user/home/XDG tree, the curl-layout OpenCode install under home, and
 * root-owned /opt/opencode paths for helpers, backups, and secrets.
 */
export const DEPLOYMENT = {
  port: 49374,
  user: OPENCODE_USER,
  home: OPENCODE_HOME,
  workspace: `${OPENCODE_HOME}/workspace`,
  baseDir: OPENCODE_BASE_DIR,
  binDir: OPENCODE_BIN_DIR,
  backupDir: `${OPENCODE_BASE_DIR}/backups`,
  secretsPath: `${OPENCODE_BASE_DIR}/secrets.env`,
  commonScriptPath: `${OPENCODE_BIN_DIR}/opencode-common.sh`,
  caddyfilePath: "/etc/caddy/Caddyfile",
  bootstrapLogPath: "/var/log/opencode-bootstrap.log",
  backupLogPath: "/var/log/opencode-backup.log",
  opencodeBin: `${OPENCODE_INSTALL_BIN_DIR}/opencode`,
  opencodeInstallBinDir: OPENCODE_INSTALL_BIN_DIR,
  xdgConfigHome: OPENCODE_XDG_CONFIG_HOME,
  xdgStateHome: OPENCODE_XDG_STATE_HOME,
  xdgDataHome: OPENCODE_XDG_DATA_HOME,
  xdgCacheHome: OPENCODE_XDG_CACHE_HOME,
  configDir: `${OPENCODE_XDG_CONFIG_HOME}/opencode`,
  dbPath: `${OPENCODE_XDG_DATA_HOME}/opencode/opencode.db`,
} as const;
