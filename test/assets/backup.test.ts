import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEPLOYMENT } from "../../lib/deployment/constants.ts";
import {
  assertShellSyntax,
  extractInstalledFile,
  renderFixture,
} from "../helpers.ts";

const script = renderFixture();

describe("backup-sync.sh", () => {
  const backup = extractInstalledFile(
    script,
    "/opt/opencode/bin/backup-sync.sh",
  );

  it("targets the bucket, region, retention, backup directory, and log file", () => {
    expect(backup).toContain('BUCKET="opencode-lightsail-123456789012"');
    expect(backup).toContain('REGION="eu-west-2"');
    expect(backup).toContain('RETENTION_DAYS="${RETENTION_DAYS:-30}"');
    expect(backup).toContain('DRY_RUN="${DRY_RUN:-0}"');
    expect(backup).toContain(
      'BACKUP_DIR="${BACKUP_DIR:-/opt/opencode/backups}"',
    );
    expect(backup).toContain('LOG="/var/log/opencode-backup.log"');
    expect(backup).toContain('PREFIX="backups/"');
    expect(backup).toContain("install -d -m 0700");
    expect(backup).toContain("umask 077");
  });

  it("records workspace backup as an explicit non-goal", () => {
    expect(backup).toContain("Workspace backups are an explicit non-goal");
    expect(backup).toContain("upstream git remotes");
  });

  it("uses sqlite3 .backup for a consistent dated database copy with restrictive permissions", () => {
    expect(backup).toContain("/home/ubuntu/.local/share/opencode/opencode.db");
    expect(backup).toContain("opencode-db-${STAMP}.db");
    expect(backup).toContain("date -u +%Y%m%dT%H%M%SZ");
    expect(backup).toContain('sqlite3 "${DB_PATH}" ".backup \'${DB_TMP}\'"');
    expect(backup).toContain("trap cleanup EXIT");
    expect(backup).toContain('rm -f "${DB_TMP}" "${CONFIG_TMP}"');
    expect(backup).toContain('chmod 0600 "${DB_TMP}"');
    expect(backup).toContain('mv -f "${DB_TMP}" "${DB_ARTIFACT}"');
  });

  it("handles a missing database and SQLite failures with clear non-zero errors", () => {
    expect(backup).toContain('if [ ! -f "${DB_PATH}" ]; then');
    expect(backup).toContain("OpenCode database not found");
    expect(backup).toContain('if ! sqlite3 "${DB_PATH}"');
    expect(backup).toContain("sqlite3 .backup failed");
    expect(backup).toContain("exit 1");
  });

  it("archives only non-secret config files and excludes service.json and cli.json", () => {
    expect(backup).toContain(
      "for name in opencode.json opencode.jsonc config.json; do",
    );
    expect(backup).toContain("service.json|cli.json) continue ;;");
    expect(backup).toContain("--exclude=service.json --exclude=cli.json");
    expect(backup).toContain("tar -czf");
    expect(backup).toContain("opencode-config-${STAMP}.tar.gz");
    expect(backup).toContain("no non-secret config files found");
    expect(backup).toContain('-C "${CONFIG_DIR}" "${config_files[@]}"');
  });

  it("syncs dated artifacts to the bucket and supports dry-run with --dryrun", () => {
    expect(backup).toContain(
      'aws s3 sync "${BACKUP_DIR}" "s3://${BUCKET}/${PREFIX}"',
    );
    expect(backup).toContain('--exclude "*"');
    expect(backup).toContain('--include "opencode-db-*.db"');
    expect(backup).toContain('--include "opencode-config-*.tar.gz"');
    expect(backup).toContain("sync_args+=(--dryrun)");
    expect(backup).toContain("aws s3 sync to s3://${BUCKET}/${PREFIX} failed");
    expect(backup).toContain("if ! aws s3 sync");
  });

  it("verifies uploaded artifacts before any pruning occurs", () => {
    expect(backup).toContain("verify_upload()");
    expect(backup).toContain("aws s3api head-object");
    expect(backup).toContain("stat -c %s");
    expect(backup).toContain("ContentLength");
    expect(backup).toContain("upload verification failed");
    expect(backup).toContain('verify_upload "${artifact}"');
    expect(backup.indexOf('verify_upload "${artifact}"')).toBeLessThan(
      backup.indexOf('log "pruning local backups'),
    );
    expect(backup.indexOf('verify_upload "${artifact}"')).toBeLessThan(
      backup.indexOf("aws s3api list-objects-v2"),
    );
    expect(backup).toContain("dry-run: would verify upload");
  });

  it("makes no mutations in the dry-run backup and delete branches", () => {
    const dryRunBranch = backup.slice(
      backup.indexOf('if [ "${DRY_RUN}" = "1" ]; then'),
      backup.indexOf("\nelse\n  install -d -m 0700"),
    );
    expect(dryRunBranch).toContain("dry-run: would create SQLite backup");
    expect(dryRunBranch).toContain("dry-run: would archive non-secret config");
    expect(dryRunBranch).not.toContain("sqlite3 ");
    expect(dryRunBranch).not.toContain("install -d");
    expect(dryRunBranch).not.toContain("tar -czf");
    expect(dryRunBranch).not.toContain("mv -f");

    const localPrune = backup.slice(
      backup.indexOf("while IFS= read -r -d '' old_file; do"),
      backup.indexOf("done < <(find"),
    );
    expect(localPrune).toContain("dry-run: would delete local");
    expect(localPrune.indexOf('if [ "${DRY_RUN}" = "1" ]')).toBeLessThan(
      localPrune.indexOf("rm -f"),
    );

    const remotePrune = backup.slice(
      backup.indexOf("while IFS= read -r key; do"),
      backup.indexOf('done <<<"${old_keys}"'),
    );
    expect(remotePrune).toContain("dry-run: would delete s3://");
    expect(remotePrune.indexOf('if [ "${DRY_RUN}" = "1" ]')).toBeLessThan(
      remotePrune.indexOf("aws s3 rm"),
    );
    expect(backup).toContain(
      'if [ "${DRY_RUN}" = "1" ] && [ ! -d "${BACKUP_DIR}" ]',
    );
  });

  it("normalizes S3 timestamps with Z, fractional seconds, and +00:00 offsets before pruning", () => {
    expect(backup).toContain("def normalize_ts:");
    expect(backup).toContain('sub("\\\\.[0-9]+"; "")');
    expect(backup).toContain('sub("\\\\+00:00$"; "Z")');
    expect(backup).toContain(".LastModified | normalize_ts | fromdateiso8601");
    expect(backup).toContain("($cutoff | fromdateiso8601)");
    const normalizeStart = backup.indexOf("def normalize_ts:");
    const keySelect = backup.indexOf("| select(.Key", normalizeStart);
    expect(normalizeStart).toBeGreaterThanOrEqual(0);
    expect(keySelect).toBeGreaterThan(normalizeStart);
    const filter = backup.slice(normalizeStart, keySelect);
    expect(filter).toContain('sub("\\\\.[0-9]+"; "")');
    expect(filter).toContain('sub("\\\\+00:00$"; "Z")');
    expect(filter).toContain(".LastModified | normalize_ts | fromdateiso8601");
  });

  it("prunes expired local and bucket backup artifacts without deleting other objects", () => {
    expect(backup).toContain('find "${BACKUP_DIR}" -maxdepth 1 -type f');
    expect(backup).toContain("-name 'opencode-db-*.db'");
    expect(backup).toContain("-name 'opencode-config-*.tar.gz'");
    expect(backup).toContain('-mtime +"${RETENTION_DAYS}"');
    expect(backup).toContain('date -u -d "${RETENTION_DAYS} days ago" +%s');
    expect(backup).toContain("aws s3api list-objects-v2");
    expect(backup).toContain('--prefix "${PREFIX}"');
    expect(backup).toContain("jq -r --arg cutoff");
    expect(backup).toContain("fromdateiso8601");
    expect(backup).toContain("^backups/(opencode-db-");
    expect(backup).toContain('aws s3 rm "s3://${BUCKET}/${key}"');
    expect(backup).toContain("failed to delete s3://${BUCKET}/${key}");
  });

  it("protects the newest valid artifact set and secrets.env regardless of age", () => {
    expect(backup).toContain("protected_local_artifact()");
    expect(backup).toContain("newest_local_stamp db");
    expect(backup).toContain("newest_local_stamp config");
    expect(backup).toContain("keeping newest valid artifact set file");
    expect(backup).toContain("$newest_db");
    expect(backup).toContain("$newest_config");
    expect(backup).toContain('select(.Key != "secrets.env")');
    expect(backup).toContain('"${key}" = "secrets.env"');
    expect(backup).toContain("keeping protected or unrelated object");
  });

  it("logs clearly and fails on listing or sync errors", () => {
    expect(backup).toContain('log "starting backup');
    expect(backup).toContain('log "sync complete"');
    expect(backup).toContain('log "prune complete');
    expect(backup).toContain("cannot list s3://${BUCKET}/${PREFIX}");
    expect(backup).toContain("failed to parse bucket listing");
    expect(backup).toContain("exit 1");
  });

  it("runs under bash syntax checks and has no unresolved placeholders", () => {
    assertShellSyntax("bash", backup);
    expect(backup.match(/__[A-Z_]+__/g) ?? []).toEqual([]);
  });
});

describe("opencode-backup.cron", () => {
  const cron = extractInstalledFile(script, "/etc/cron.d/opencode-backup");

  it("runs nightly at 04:30 UTC as root after the 03:00 UTC AutoSnapshot", () => {
    expect(cron).toContain("SHELL=/bin/bash");
    expect(cron).toContain(
      "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    );
    expect(cron).toContain(
      `30 4 * * * root ${DEPLOYMENT.binDir}/backup-sync.sh`,
    );
    expect(cron).not.toMatch(/__[A-Z_]+__/g);
    expect(script).toContain(
      "cat > /etc/cron.d/opencode-backup <<'OPENCODE_FILE_EOF'",
    );
    expect(script).toContain("chmod 0644 /etc/cron.d/opencode-backup");
  });
});

interface BackupHarness {
  root: string;
  backupDir: string;
  configDir: string;
  dbPath: string;
  logPath: string;
  binDir: string;
  awsLog: string;
  listPath: string;
  scriptPath: string;
  run: (env?: Record<string, string>) => {
    status: number | null;
    stdout: string;
    stderr: string;
  };
}

const tempRoots: string[] = [];
const renderBackupScript = extractInstalledFile(
  renderFixture(),
  "/opt/opencode/bin/backup-sync.sh",
);

const AWS_STUB = [
  "#!/bin/bash",
  "set -euo pipefail",
  'printf \'%s\\n\' "$*" >> "${AWS_STUB_LOG}"',
  'if [ "$1" = "s3" ] && [ "$2" = "sync" ]; then',
  '  if [ "${AWS_SYNC_FAIL:-0}" = "1" ]; then',
  '    echo "simulated sync failure" >&2',
  "    exit 1",
  "  fi",
  "  exit 0",
  "fi",
  'if [ "$1" = "s3api" ] && [ "$2" = "list-objects-v2" ]; then',
  '  if [ "${AWS_LIST_FAIL:-0}" = "1" ]; then',
  '    echo "simulated list failure" >&2',
  "    exit 1",
  "  fi",
  '  if [ "${AWS_LIST_INVALID:-0}" = "1" ]; then',
  "    printf 'not-json\\n'",
  "    exit 0",
  "  fi",
  '  cat "${AWS_STUB_LIST}"',
  "  exit 0",
  "fi",
  'if [ "$1" = "s3api" ] && [ "$2" = "head-object" ]; then',
  '  if [ "${AWS_HEAD_FAIL:-0}" = "1" ]; then',
  '    echo "simulated head failure" >&2',
  "    exit 1",
  "  fi",
  '  key=""',
  "  shift 2",
  '  while [ "$#" -gt 0 ]; do',
  '    case "$1" in',
  "      --key)",
  '        key="$2"',
  "        shift 2",
  "        ;;",
  "      *)",
  "        shift",
  "        ;;",
  "    esac",
  "  done",
  '  if [ -n "${AWS_HEAD_SIZE:-}" ]; then',
  '    printf \'{"ContentLength": %s}\\n\' "${AWS_HEAD_SIZE}"',
  "    exit 0",
  "  fi",
  '  name="${key#backups/}"',
  '  if [ -f "${BACKUP_DIR}/${name}" ]; then',
  '    size="$(stat -c %s "${BACKUP_DIR}/${name}")"',
  '    printf \'{"ContentLength": %s}\\n\' "${size}"',
  "    exit 0",
  "  fi",
  '  echo "simulated missing object ${key}" >&2',
  "  exit 1",
  "fi",
  'if [ "$1" = "s3" ] && [ "$2" = "rm" ]; then',
  '  if [ "${AWS_RM_FAIL:-0}" = "1" ]; then',
  '    echo "simulated rm failure" >&2',
  "    exit 1",
  "  fi",
  "  exit 0",
  "fi",
  'echo "unexpected aws invocation: $*" >&2',
  "exit 1",
].join("\n");

const oldTimestamp = new Date("2020-01-01T00:00:00Z");

const createHarness = (): BackupHarness => {
  mkdirSync("/tmp/opencode", { recursive: true });
  const root = mkdtempSync(join("/tmp/opencode", "opencode-lightsail-backup-"));
  tempRoots.push(root);
  const backupDir = join(root, "backups");
  const configDir = join(root, "config");
  const dbPath = join(root, "state", "opencode.db");
  const logPath = join(root, "backup.log");
  const binDir = join(root, "bin");
  const awsLog = join(root, "aws.log");
  const listPath = join(root, "list.json");
  const scriptPath = join(root, "backup-sync.sh");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(listPath, JSON.stringify({ Contents: [] }));
  writeFileSync(
    scriptPath,
    renderBackupScript.replace(
      'LOG="/var/log/opencode-backup.log"',
      `LOG="${logPath}"`,
    ),
    { mode: 0o755 },
  );
  chmodSync(scriptPath, 0o755);
  const awsPath = join(binDir, "aws");
  writeFileSync(awsPath, AWS_STUB, { mode: 0o755 });
  chmodSync(awsPath, 0o755);
  return {
    root,
    backupDir,
    configDir,
    dbPath,
    logPath,
    binDir,
    awsLog,
    listPath,
    scriptPath,
    run: (env = {}) => {
      const result = spawnSync("bash", [scriptPath], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH ?? ""}`,
          BACKUP_DIR: backupDir,
          CONFIG_DIR: configDir,
          DB_PATH: dbPath,
          AWS_STUB_LOG: awsLog,
          AWS_STUB_LIST: listPath,
          ...env,
        },
      });
      if (result.error) throw result.error;
      return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    },
  };
};

const createDatabase = (path: string): void => {
  mkdirSync(dirname(path), { recursive: true });
  const result = spawnSync(
    "sqlite3",
    [
      path,
      "CREATE TABLE sessions(id INTEGER PRIMARY KEY, value TEXT); INSERT INTO sessions(value) VALUES ('secret');",
    ],
    { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  expect(result.status).toBe(0);
};

const writeOldFile = (path: string, content = "old artifact"): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  utimesSync(path, oldTimestamp, oldTimestamp);
};

const listContents = (
  keys: readonly { key: string; modified?: string }[],
): string =>
  JSON.stringify({
    Contents: keys.map(({ key, modified = "2020-01-01T00:00:00.000Z" }) => ({
      Key: key,
      LastModified: modified,
    })),
  });

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("backup-sync.sh behavior", () => {
  it("creates a paired database and config archive with restrictive modes and verifies uploads", () => {
    const harness = createHarness();
    createDatabase(harness.dbPath);
    mkdirSync(harness.configDir, { recursive: true });
    writeFileSync(
      join(harness.configDir, "opencode.json"),
      '{"theme":"dark"}\n',
    );
    writeFileSync(
      join(harness.configDir, "service.json"),
      '{"password":"secret"}\n',
    );
    writeFileSync(join(harness.configDir, "cli.json"), '{"token":"secret"}\n');

    const result = harness.run();
    expect(result.status).toBe(0);

    const artifacts = readdirSync(harness.backupDir).sort();
    const dbNames = artifacts.filter((name) =>
      /^opencode-db-\d{8}T\d{6}Z\.db$/.test(name),
    );
    const configNames = artifacts.filter((name) =>
      /^opencode-config-\d{8}T\d{6}Z\.tar\.gz$/.test(name),
    );
    expect(dbNames).toHaveLength(1);
    expect(configNames).toHaveLength(1);
    expect(artifacts.some((name) => name.endsWith(".tmp"))).toBe(false);

    const dbName = dbNames[0] ?? "";
    const stamp = dbName.slice("opencode-db-".length, -".db".length);
    expect(configNames[0]).toBe(`opencode-config-${stamp}.tar.gz`);

    const dbArtifact = join(harness.backupDir, dbName);
    const configArtifact = join(
      harness.backupDir,
      `opencode-config-${stamp}.tar.gz`,
    );
    expect(statSync(dbArtifact).mode & 0o777).toBe(0o600);
    expect(statSync(configArtifact).mode & 0o777).toBe(0o600);

    const integrity = spawnSync(
      "sqlite3",
      [dbArtifact, "PRAGMA integrity_check;"],
      {
        encoding: "utf8",
      },
    );
    expect(integrity.stdout.trim()).toBe("ok");

    const archive = spawnSync("tar", ["-tzf", configArtifact], {
      encoding: "utf8",
    });
    expect(archive.status).toBe(0);
    const archiveEntries = archive.stdout;
    expect(archiveEntries).toContain("opencode.json");
    expect(archiveEntries).not.toContain("service.json");
    expect(archiveEntries).not.toContain("cli.json");

    const awsCalls = readFileSync(harness.awsLog, "utf8");
    expect(awsCalls).toContain(`--key backups/opencode-db-${stamp}.db`);
    expect(awsCalls).toContain(`--key backups/opencode-config-${stamp}.tar.gz`);
    expect(
      awsCalls.split("\n").filter((line) => line.includes("head-object")),
    ).toHaveLength(2);
    expect(readFileSync(harness.logPath, "utf8")).toContain(
      "upload verification complete",
    );
  });

  it("skips the config archive when only secret config files exist", () => {
    const harness = createHarness();
    createDatabase(harness.dbPath);
    mkdirSync(harness.configDir, { recursive: true });
    writeFileSync(join(harness.configDir, "service.json"), "{}\n");
    writeFileSync(join(harness.configDir, "cli.json"), "{}\n");

    const result = harness.run();
    expect(result.status).toBe(0);
    const artifacts = readdirSync(harness.backupDir);
    expect(
      artifacts.filter((name) => name.startsWith("opencode-db-")),
    ).toHaveLength(1);
    expect(
      artifacts.filter((name) => name.startsWith("opencode-config-")),
    ).toHaveLength(0);
    expect(result.stdout).toContain("no non-secret config files found");
    const awsCalls = readFileSync(harness.awsLog, "utf8");
    expect(
      awsCalls.split("\n").filter((line) => line.includes("head-object")),
    ).toHaveLength(1);
  });

  it("never prunes the newest valid set, secrets.env, or unrelated objects", () => {
    const harness = createHarness();
    createDatabase(harness.dbPath);

    const newestDb = "opencode-db-20990101T000000Z.db";
    const newestConfig = "opencode-config-20990101T000000Z.tar.gz";
    const olderDb = "opencode-db-20200101T000000Z.db";
    const olderConfig = "opencode-config-20200101T000000Z.tar.gz";
    writeOldFile(join(harness.backupDir, newestDb));
    writeOldFile(join(harness.backupDir, newestConfig));
    writeOldFile(join(harness.backupDir, olderDb));
    writeOldFile(join(harness.backupDir, olderConfig));
    writeOldFile(join(harness.backupDir, "notes.txt"));
    writeOldFile(join(harness.backupDir, "opencode-db-unrelated.db"));

    writeFileSync(
      harness.listPath,
      listContents([
        { key: "backups/opencode-db-20990101T000000Z.db" },
        { key: "backups/opencode-config-20990101T000000Z.tar.gz" },
        { key: "backups/opencode-db-20200101T000000Z.db" },
        { key: "backups/opencode-config-20200101T000000Z.tar.gz" },
        { key: "secrets.env" },
        { key: "backups/notes.txt" },
        { key: "backups/opencode-db-unrelated.db" },
      ]),
    );

    const result = harness.run({ RETENTION_DAYS: "1" });
    expect(result.status).toBe(0);

    const localArtifacts = readdirSync(harness.backupDir);
    expect(localArtifacts).toContain(newestDb);
    expect(localArtifacts).toContain(newestConfig);
    expect(localArtifacts).not.toContain(olderDb);
    expect(localArtifacts).not.toContain(olderConfig);
    expect(localArtifacts).toContain("notes.txt");
    expect(localArtifacts).toContain("opencode-db-unrelated.db");

    const awsCalls = readFileSync(harness.awsLog, "utf8");
    const rmCalls = awsCalls
      .split("\n")
      .filter((line) => line.startsWith("s3 rm "))
      .sort();
    expect(rmCalls).toEqual(
      [
        "s3 rm s3://opencode-lightsail-123456789012/backups/opencode-config-20200101T000000Z.tar.gz --region eu-west-2",
        "s3 rm s3://opencode-lightsail-123456789012/backups/opencode-db-20200101T000000Z.db --region eu-west-2",
      ].sort(),
    );
    expect(awsCalls).not.toContain(
      "s3 rm s3://opencode-lightsail-123456789012/secrets.env",
    );
    expect(awsCalls).not.toContain(
      "s3 rm s3://opencode-lightsail-123456789012/backups/notes.txt",
    );
    expect(awsCalls).not.toContain("20990101T000000Z");
    expect(result.stdout).toContain(
      `keeping newest valid artifact set file ${join(harness.backupDir, newestDb)}`,
    );
  });

  it("keeps dry-run non-mutating while logging planned backup, verification, and deletion work", () => {
    const harness = createHarness();
    const newestDb = "opencode-db-20990101T000000Z.db";
    const newestConfig = "opencode-config-20990101T000000Z.tar.gz";
    const olderDb = "opencode-db-20200101T000000Z.db";
    const olderConfig = "opencode-config-20200101T000000Z.tar.gz";
    writeOldFile(join(harness.backupDir, newestDb));
    writeOldFile(join(harness.backupDir, newestConfig));
    writeOldFile(join(harness.backupDir, olderDb));
    writeOldFile(join(harness.backupDir, olderConfig));
    mkdirSync(harness.configDir, { recursive: true });
    writeFileSync(join(harness.configDir, "opencode.json"), "{}\n");
    writeFileSync(
      harness.listPath,
      listContents([
        { key: "backups/opencode-db-20990101T000000Z.db" },
        { key: "backups/opencode-config-20990101T000000Z.tar.gz" },
        { key: "backups/opencode-db-20200101T000000Z.db" },
        { key: "backups/opencode-config-20200101T000000Z.tar.gz" },
      ]),
    );
    const before = readdirSync(harness.backupDir).sort();

    const result = harness.run({ DRY_RUN: "1", RETENTION_DAYS: "1" });
    expect(result.status).toBe(0);
    expect(readdirSync(harness.backupDir).sort()).toEqual(before);

    const awsCalls = readFileSync(harness.awsLog, "utf8");
    expect(awsCalls).toContain("s3 sync ");
    expect(awsCalls).toContain("--dryrun");
    expect(awsCalls).not.toContain("head-object");
    expect(awsCalls).not.toContain("s3 rm ");
    expect(awsCalls).toContain("list-objects-v2");

    expect(result.stdout).toContain("dry-run: would create SQLite backup");
    expect(result.stdout).toContain("dry-run: would verify upload");
    expect(result.stdout).toContain(
      `dry-run: would delete local ${join(harness.backupDir, olderDb)}`,
    );
    expect(result.stdout).toContain(
      "dry-run: would delete s3://opencode-lightsail-123456789012/backups/opencode-db-20200101T000000Z.db",
    );
  });

  it("does not create the backup directory during dry-run when it is missing", () => {
    const harness = createHarness();
    const result = harness.run({ DRY_RUN: "1" });
    expect(result.status).toBe(0);
    expect(existsSync(harness.backupDir)).toBe(false);
    expect(result.stdout).toContain("local backup directory");
    expect(result.stdout).toContain("skipping sync preview");
    const awsCalls = readFileSync(harness.awsLog, "utf8");
    expect(awsCalls).not.toContain("s3 sync ");
    expect(awsCalls).not.toContain("head-object");
    expect(awsCalls).not.toContain("s3 rm ");
  });

  it("fails non-zero with an actionable line when the database is missing", () => {
    const harness = createHarness();
    const result = harness.run();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("OpenCode database not found");
    expect(result.stdout).not.toContain("BACKUP_STAMP=");
    expect(existsSync(harness.awsLog)).toBe(false);
  });

  it("prunes nothing when sync fails", () => {
    const harness = createHarness();
    createDatabase(harness.dbPath);
    const oldArtifact = join(
      harness.backupDir,
      "opencode-db-20200101T000000Z.db",
    );
    writeOldFile(oldArtifact);

    const result = harness.run({ RETENTION_DAYS: "1", AWS_SYNC_FAIL: "1" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "aws s3 sync to s3://opencode-lightsail-123456789012/backups/ failed",
    );
    expect(result.stdout).not.toContain("BACKUP_STAMP=");
    expect(existsSync(oldArtifact)).toBe(true);
    const awsCalls = readFileSync(harness.awsLog, "utf8");
    expect(awsCalls).toContain("s3 sync ");
    expect(awsCalls).not.toContain("head-object");
    expect(awsCalls).not.toContain("list-objects-v2");
    expect(awsCalls).not.toContain("s3 rm ");
  });

  it("prunes nothing when upload verification fails", () => {
    const scenarios: { env: Record<string, string>; message: string }[] = [
      {
        env: { AWS_HEAD_FAIL: "1" },
        message: "cannot read s3://opencode-lightsail-123456789012/backups/",
      },
      { env: { AWS_HEAD_SIZE: "1" }, message: "is 1 bytes, expected" },
    ];
    for (const scenario of scenarios) {
      const harness = createHarness();
      createDatabase(harness.dbPath);
      const oldArtifact = join(
        harness.backupDir,
        "opencode-db-20200101T000000Z.db",
      );
      writeOldFile(oldArtifact);
      const result = harness.run({ RETENTION_DAYS: "1", ...scenario.env });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("upload verification failed");
      expect(result.stderr).toContain(scenario.message);
      expect(result.stdout).not.toContain("BACKUP_STAMP=");
      expect(existsSync(oldArtifact)).toBe(true);
      const awsCalls = readFileSync(harness.awsLog, "utf8");
      expect(awsCalls).toContain("head-object");
      expect(awsCalls).not.toContain("list-objects-v2");
      expect(awsCalls).not.toContain("s3 rm ");
    }
  });

  it("fails non-zero and prunes nothing when bucket listing fails or is invalid", () => {
    const scenarios: { env: Record<string, string>; message: string }[] = [
      {
        env: { AWS_LIST_FAIL: "1" },
        message: "cannot list s3://opencode-lightsail-123456789012/backups/",
      },
      {
        env: { AWS_LIST_INVALID: "1" },
        message: "failed to parse bucket listing",
      },
    ];
    for (const scenario of scenarios) {
      const harness = createHarness();
      createDatabase(harness.dbPath);
      const oldArtifact = join(
        harness.backupDir,
        "opencode-db-20200101T000000Z.db",
      );
      writeOldFile(oldArtifact);
      const result = harness.run({ RETENTION_DAYS: "1", ...scenario.env });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(scenario.message);
      expect(result.stdout).not.toContain("BACKUP_STAMP=");
      expect(existsSync(oldArtifact)).toBe(true);
      const awsCalls = readFileSync(harness.awsLog, "utf8");
      expect(awsCalls).toContain("list-objects-v2");
      expect(awsCalls).not.toContain("s3 rm ");
    }
  });
});
