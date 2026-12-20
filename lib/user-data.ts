import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import type { TlsMode } from "./config/schema.ts";

const assetsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "assets");

export interface UserDataValues {
  hostname: string;
  bucketName: string;
  region: string;
  opencodeVersion: string;
  backupRetentionDays: number;
  tlsMode: TlsMode;
}

interface InstanceFile {
  asset: string;
  target: string;
  mode: string;
}

const INSTANCE_FILES: InstanceFile[] = [
  {
    asset: "fetch-secrets.sh",
    target: "/opt/opencode/bin/fetch-secrets.sh",
    mode: "0750",
  },
  {
    asset: "opencode-secrets.service",
    target: "/etc/systemd/system/opencode-secrets.service",
    mode: "0644",
  },
  {
    asset: "update.sh",
    target: "/opt/opencode/bin/update.sh",
    mode: "0750",
  },
  {
    asset: "backup-sync.sh",
    target: "/opt/opencode/bin/backup-sync.sh",
    mode: "0750",
  },
  {
    asset: "opencode.service",
    target: "/etc/systemd/system/opencode.service",
    mode: "0644",
  },
  {
    asset: "opencode-backup.cron",
    target: "/etc/cron.d/opencode-backup",
    mode: "0644",
  },
];

const TOKEN_PATTERN = /__[A-Z_]+__/g;
const BOOTSTRAP_PATH = "/usr/local/sbin/opencode-bootstrap.sh";
const USER_DATA_STUB_PATH = "/usr/local/sbin/opencode-user-data.sh";
const BOOTSTRAP_MARKER = "OPENCODE_BOOTSTRAP_EOF";
const FILE_MARKER = "OPENCODE_FILE_EOF";
const FILES_PLACEHOLDER = "# __FILES__";

const readAsset = (asset: string): string => readFileSync(join(assetsDir, asset), "utf8");

const substitute = (text: string, values: UserDataValues): string =>
  text
    .replaceAll("__HOSTNAME__", values.hostname)
    .replaceAll("__BUCKET__", values.bucketName)
    .replaceAll("__REGION__", values.region)
    .replaceAll("__OPENCODE_VERSION__", values.opencodeVersion)
    .replaceAll("__BACKUP_RETENTION_DAYS__", String(values.backupRetentionDays));

const heredocBlock = (file: InstanceFile, content: string): string => {
  if (content.includes(FILE_MARKER)) {
    throw new Error(`${file.asset} contains the heredoc marker`);
  }
  return [
    `install -d -m 0755 "$(dirname ${file.target})"`,
    `cat > ${file.target} <<'${FILE_MARKER}'`,
    content.endsWith("\n") ? content.slice(0, -1) : content,
    FILE_MARKER,
    `chmod ${file.mode} ${file.target}`,
    "",
  ].join("\n");
};

/*
  Lightsail prepends its own #!/bin/sh script to the user data, so our shebang
  becomes a comment and dash runs everything. The wrapper stays POSIX and hands
  the real script to bash.
*/
const wrapForLightsail = (bashScript: string): string => {
  if (bashScript.includes(BOOTSTRAP_MARKER)) {
    throw new Error("bootstrap.sh contains the wrapper heredoc marker");
  }
  return [
    "#!/bin/sh",
    `cat > ${BOOTSTRAP_PATH} <<'${BOOTSTRAP_MARKER}'`,
    bashScript.endsWith("\n") ? bashScript.slice(0, -1) : bashScript,
    BOOTSTRAP_MARKER,
    `chmod 0700 ${BOOTSTRAP_PATH}`,
    `exec /bin/bash ${BOOTSTRAP_PATH}`,
    "",
  ].join("\n");
};

export const renderUserData = (values: UserDataValues): string => {
  const bootstrapSource = readAsset("bootstrap.sh");
  if (!bootstrapSource.includes(FILES_PLACEHOLDER)) {
    throw new Error("bootstrap.sh is missing the file placeholder");
  }
  const caddyfile: InstanceFile = {
    asset: values.tlsMode === "http" ? "Caddyfile.http" : "Caddyfile",
    target: "/etc/caddy/Caddyfile",
    mode: "0644",
  };
  const files = [...INSTANCE_FILES, caddyfile]
    .map((file) => heredocBlock(file, substitute(readAsset(file.asset), values)))
    .join("\n");
  const rendered = substitute(bootstrapSource.replace(FILES_PLACEHOLDER, files), values);

  const leftover = rendered.match(TOKEN_PATTERN);
  if (leftover) {
    throw new Error(`Unreplaced user-data tokens: ${[...new Set(leftover)].join(", ")}`);
  }
  return wrapForLightsail(rendered);
};

const MAX_USER_DATA_BYTES = 16 * 1024;

/*
  Lightsail rejects user data over 16 KB. Compress the rendered bootstrap with
  gzip+base64 behind a tiny POSIX stub so larger assets still fit the limit.
*/
export const compressUserData = (script: string): string => {
  const encoded = gzipSync(Buffer.from(script, "utf8")).toString("base64");
  const compressed = [
    "#!/bin/sh",
    "set -eu",
    `echo '${encoded}' | base64 -d | gzip -dc > ${USER_DATA_STUB_PATH}`,
    `chmod 0700 ${USER_DATA_STUB_PATH}`,
    `exec /bin/sh ${USER_DATA_STUB_PATH}`,
    "",
  ].join("\n");
  if (Buffer.byteLength(compressed, "utf8") > MAX_USER_DATA_BYTES) {
    throw new Error("Compressed user data still exceeds the Lightsail 16 KB limit");
  }
  return compressed;
};
