import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderUserData } from "../lib/user-data.ts";

const readAsset = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../assets/${name}`, import.meta.url)), "utf8");

const script = renderUserData({
  hostname: "test.example.com",
  bucketName: "bazook-611411462849",
  region: "eu-west-2",
  opencodeVersion: "2.6.4",
  backupRetentionDays: 30,
  tlsMode: "auto",
});

const extractBackup = (userData: string): string => {
  const startMarker = "cat > /opt/opencode/bin/backup-sync.sh <<'OPENCODE_FILE_EOF'\n";
  const start = userData.indexOf(startMarker);
  expect(start).toBeGreaterThanOrEqual(0);
  const bodyStart = start + startMarker.length;
  const end = userData.indexOf("\nOPENCODE_FILE_EOF\n", bodyStart);
  expect(end).toBeGreaterThan(bodyStart);
  return userData.slice(bodyStart, end);
};

describe("backup-sync.sh", () => {
  const backup = extractBackup(script);

  it("targets the bucket, region, retention, backup directory, and log file", () => {
    expect(backup).toContain('BUCKET="bazook-611411462849"');
    expect(backup).toContain('REGION="eu-west-2"');
    expect(backup).toContain('RETENTION_DAYS="${RETENTION_DAYS:-30}"');
    expect(backup).toContain('DRY_RUN="${DRY_RUN:-0}"');
    expect(backup).toContain('BACKUP_DIR="${BACKUP_DIR:-/opt/opencode/backups}"');
    expect(backup).toContain('LOG="/var/log/opencode-backup.log"');
    expect(backup).toContain('PREFIX="backups/"');
    expect(backup).toContain("install -d -m 0700");
    expect(backup).toContain("umask 077");
  });

  it("uses sqlite3 .backup for a consistent dated database copy with restrictive permissions", () => {
    expect(backup).toContain("/home/ubuntu/.local/share/opencode/opencode.db");
    expect(backup).toContain("opencode-db-${STAMP}.db");
    expect(backup).toContain('date -u +%Y%m%dT%H%M%SZ');
    expect(backup).toContain("sqlite3 \"${DB_PATH}\" \".backup '${DB_TMP}'\"");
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
    expect(backup).toContain("for name in opencode.json opencode.jsonc config.json; do");
    expect(backup).toContain("service.json|cli.json) continue ;;");
    expect(backup).toContain("--exclude=service.json --exclude=cli.json");
    expect(backup).toContain("tar -czf");
    expect(backup).toContain("opencode-config-${STAMP}.tar.gz");
    expect(backup).toContain("no non-secret config files found");
    expect(backup).toContain("-C \"${CONFIG_DIR}\" \"${config_files[@]}\"");
  });

  it("syncs dated artifacts to the bucket and supports dry-run with --dryrun", () => {
    expect(backup).toContain('aws s3 sync "${BACKUP_DIR}" "s3://${BUCKET}/${PREFIX}"');
    expect(backup).toContain('--exclude "*"');
    expect(backup).toContain('--include "opencode-db-*.db"');
    expect(backup).toContain('--include "opencode-config-*.tar.gz"');
    expect(backup).toContain("sync_args+=(--dryrun)");
    expect(backup).toContain("aws s3 sync to s3://${BUCKET}/${PREFIX} failed");
    expect(backup).toContain('if ! aws s3 sync');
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
      backup.indexOf('while IFS= read -r -d \'\' old_file; do'),
      backup.indexOf("done < <(find"),
    );
    expect(localPrune).toContain("dry-run: would delete local");
    expect(localPrune.indexOf('if [ "${DRY_RUN}" = "1" ]')).toBeLessThan(
      localPrune.indexOf("rm -f"),
    );

    const remotePrune = backup.slice(
      backup.indexOf('while IFS= read -r key; do'),
      backup.indexOf('done <<<"${old_keys}"'),
    );
    expect(remotePrune).toContain("dry-run: would delete s3://");
    expect(remotePrune.indexOf('if [ "${DRY_RUN}" = "1" ]')).toBeLessThan(
      remotePrune.indexOf("aws s3 rm"),
    );
    expect(backup).toContain('if [ "${DRY_RUN}" = "1" ] && [ ! -d "${BACKUP_DIR}" ]');
  });

  it("normalizes S3 timestamps with Z, fractional seconds, and +00:00 offsets before pruning", () => {
    expect(backup).toContain('def normalize_ts:');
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
    expect(backup).toContain("find \"${BACKUP_DIR}\" -maxdepth 1 -type f");
    expect(backup).toContain("-name 'opencode-db-*.db'");
    expect(backup).toContain("-name 'opencode-config-*.tar.gz'");
    expect(backup).toContain('-mtime +"${RETENTION_DAYS}"');
    expect(backup).toContain("date -u -d \"${RETENTION_DAYS} days ago\" +%s");
    expect(backup).toContain("aws s3api list-objects-v2");
    expect(backup).toContain("--prefix \"${PREFIX}\"");
    expect(backup).toContain("jq -r --arg cutoff");
    expect(backup).toContain("fromdateiso8601");
    expect(backup).toContain("^backups/(opencode-db-");
    expect(backup).toContain("aws s3 rm \"s3://${BUCKET}/${key}\"");
    expect(backup).toContain("failed to delete s3://${BUCKET}/${key}");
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
    const result = spawnSync("bash", ["-n"], { input: backup, encoding: "utf8" });
    if (result.error) throw result.error;
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: "" });
    expect(backup.match(/__[A-Z_]+__/g) ?? []).toEqual([]);
  });
});

describe("opencode-backup.cron", () => {
  const cron = readAsset("opencode-backup.cron");

  it("runs nightly at 04:30 UTC as root after the 03:00 UTC AutoSnapshot", () => {
    expect(cron).toContain("SHELL=/bin/bash");
    expect(cron).toContain(
      "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    );
    expect(cron).toContain("30 4 * * * root /opt/opencode/bin/backup-sync.sh\n");
    expect(cron.endsWith("\n")).toBe(true);
    expect(script).toContain("cat > /etc/cron.d/opencode-backup <<'OPENCODE_FILE_EOF'");
    expect(script).toContain("chmod 0644 /etc/cron.d/opencode-backup");
  });
});
