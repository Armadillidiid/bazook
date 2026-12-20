export const BOOTSTRAP_ASSET = "bootstrap.sh";
export const COMMON_HELPER_ASSET = "opencode-common.sh";
/** Placeholder comment in bootstrap.sh replaced with opencode-common.sh source. */
export const COMMON_HELPERS_PLACEHOLDER = "# __COMMON_HELPERS__";
/** Path of the bash bootstrap written by the POSIX user-data wrapper. */
export const BOOTSTRAP_PATH = "/usr/local/sbin/opencode-bootstrap.sh";
/** Compressed-stub path; distinct from BOOTSTRAP_PATH so it never overwrites the running script. */
export const USER_DATA_STUB_PATH = "/usr/local/sbin/opencode-user-data.sh";
/** Heredoc markers; rendering fails if asset content contains them. */
export const BOOTSTRAP_MARKER = "OPENCODE_BOOTSTRAP_EOF";
export const FILE_MARKER = "OPENCODE_FILE_EOF";
/** Placeholder comment in bootstrap.sh replaced with installed-file heredocs. */
export const FILES_PLACEHOLDER = "# __FILES__";
