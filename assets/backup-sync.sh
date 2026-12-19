#!/bin/bash
set -euo pipefail
umask 077

BUCKET="__BUCKET__"
REGION="__REGION__"
RETENTION_DAYS="${RETENTION_DAYS:-__BACKUP_RETENTION_DAYS__}"
DRY_RUN="${DRY_RUN:-0}"
DB_PATH="${DB_PATH:-/home/ubuntu/.local/share/opencode/opencode.db}"
CONFIG_DIR="${CONFIG_DIR:-/home/ubuntu/.config/opencode}"
BACKUP_DIR="${BACKUP_DIR:-/opt/opencode/backups}"
PREFIX="backups/"
LOG="/var/log/opencode-backup.log"

log() { printf '%s [backup] %s\n' "$(date -u +%FT%TZ)" "$*" | tee -a "${LOG}"; }
fail() {
  log "ERROR: $*" >&2
  exit 1
}

if ! [[ "${RETENTION_DAYS}" =~ ^[1-9][0-9]*$ ]]; then
  fail "RETENTION_DAYS must be a positive integer, got '${RETENTION_DAYS}'"
fi
if [ "${DRY_RUN}" != "0" ] && [ "${DRY_RUN}" != "1" ]; then
  fail "DRY_RUN must be 0 or 1, got '${DRY_RUN}'"
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DB_ARTIFACT="${BACKUP_DIR}/opencode-db-${STAMP}.db"
CONFIG_ARTIFACT="${BACKUP_DIR}/opencode-config-${STAMP}.tar.gz"
DB_TMP="${DB_ARTIFACT}.tmp"
CONFIG_TMP="${CONFIG_ARTIFACT}.tmp"

cleanup() {
  rm -f "${DB_TMP}" "${CONFIG_TMP}"
}

log "starting backup dry_run=${DRY_RUN} retention_days=${RETENTION_DAYS} stamp=${STAMP}"

# Archive only non-secret config files. Managed service and CLI credentials
# (service.json, cli.json) must never enter backups.
config_files=()
for name in opencode.json opencode.jsonc config.json; do
  case "${name}" in
    service.json|cli.json) continue ;;
  esac
  if [ -f "${CONFIG_DIR}/${name}" ]; then
    config_files+=("${name}")
  fi
done

if [ "${DRY_RUN}" = "1" ]; then
  log "dry-run: would create SQLite backup ${DB_ARTIFACT} from ${DB_PATH}"
  log "dry-run: would archive non-secret config from ${CONFIG_DIR} to ${CONFIG_ARTIFACT}"
  if [ -f "${DB_PATH}" ]; then
    log "dry-run: source database present at ${DB_PATH}"
  else
    log "dry-run: WARN source database missing at ${DB_PATH}"
  fi
  if [ "${#config_files[@]}" -gt 0 ]; then
    log "dry-run: would include config files: ${config_files[*]}"
  else
    log "dry-run: no non-secret config files found; config archive would be skipped"
  fi
else
  install -d -m 0700 "${BACKUP_DIR}"
  trap cleanup EXIT

  if [ ! -f "${DB_PATH}" ]; then
    fail "OpenCode database not found at ${DB_PATH}; cannot create SQLite backup"
  fi
  log "creating consistent SQLite backup ${DB_ARTIFACT} from ${DB_PATH}"
  if ! sqlite3 "${DB_PATH}" ".backup '${DB_TMP}'"; then
    fail "sqlite3 .backup failed for ${DB_PATH}"
  fi
  chmod 0600 "${DB_TMP}"
  mv -f "${DB_TMP}" "${DB_ARTIFACT}"

  if [ "${#config_files[@]}" -gt 0 ]; then
    log "archiving non-secret config files: ${config_files[*]}"
    if ! tar -czf "${CONFIG_TMP}" --exclude=service.json --exclude=cli.json -C "${CONFIG_DIR}" "${config_files[@]}"; then
      fail "failed to archive OpenCode config from ${CONFIG_DIR}"
    fi
    chmod 0600 "${CONFIG_TMP}"
    mv -f "${CONFIG_TMP}" "${CONFIG_ARTIFACT}"
  else
    log "no non-secret config files found in ${CONFIG_DIR}; skipping config archive"
  fi
fi

sync_args=(
  --region "${REGION}"
  --exclude "*"
  --include "opencode-db-*.db"
  --include "opencode-config-*.tar.gz"
)
if [ "${DRY_RUN}" = "1" ]; then
  sync_args+=(--dryrun)
fi

if [ "${DRY_RUN}" = "1" ] && [ ! -d "${BACKUP_DIR}" ]; then
  log "dry-run: local backup directory ${BACKUP_DIR} does not exist; skipping sync preview"
else
  if [ "${DRY_RUN}" = "1" ]; then
    log "dry-run: would sync ${BACKUP_DIR} to s3://${BUCKET}/${PREFIX} with aws s3 sync --dryrun"
  else
    log "syncing ${BACKUP_DIR} to s3://${BUCKET}/${PREFIX}"
  fi
  if ! aws s3 sync "${BACKUP_DIR}" "s3://${BUCKET}/${PREFIX}" "${sync_args[@]}"; then
    fail "aws s3 sync to s3://${BUCKET}/${PREFIX} failed"
  fi
  log "sync complete"
fi

log "pruning local backups older than ${RETENTION_DAYS} days in ${BACKUP_DIR}"
while IFS= read -r -d '' old_file; do
  if [ "${DRY_RUN}" = "1" ]; then
    log "dry-run: would delete local ${old_file}"
  else
    rm -f "${old_file}"
    log "deleted local ${old_file}"
  fi
done < <(find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name 'opencode-db-*.db' -o -name 'opencode-config-*.tar.gz' \) -mtime +"${RETENTION_DAYS}" -print0 2>/dev/null || true)

cutoff_epoch="$(date -u -d "${RETENTION_DAYS} days ago" +%s)"
cutoff_iso="$(date -u -d "@${cutoff_epoch}" +%Y-%m-%dT%H:%M:%SZ)"
log "pruning bucket objects under s3://${BUCKET}/${PREFIX} older than ${RETENTION_DAYS} days (before ${cutoff_iso})"
if ! objects_json="$(aws s3api list-objects-v2 --bucket "${BUCKET}" --prefix "${PREFIX}" --region "${REGION}" --output json)"; then
  fail "cannot list s3://${BUCKET}/${PREFIX} for retention pruning"
fi
if ! old_keys="$(printf '%s\n' "${objects_json}" | jq -r --arg cutoff "${cutoff_iso}" '
  def normalize_ts:
    sub("\\.[0-9]+"; "")
    | sub("\\+00:00$"; "Z");
  (.Contents // [])[]
  | select((.LastModified | normalize_ts | fromdateiso8601) < ($cutoff | fromdateiso8601))
  | select(.Key | test("^backups/(opencode-db-[0-9]+T[0-9]+Z\\.db|opencode-config-[0-9]+T[0-9]+Z\\.tar\\.gz)$"))
  | .Key
')"; then
  fail "failed to parse bucket listing for retention pruning"
fi
while IFS= read -r key; do
  if [ -z "${key}" ]; then
    continue
  fi
  if [ "${DRY_RUN}" = "1" ]; then
    log "dry-run: would delete s3://${BUCKET}/${key}"
  else
    if ! aws s3 rm "s3://${BUCKET}/${key}" --region "${REGION}" >/dev/null; then
      fail "failed to delete s3://${BUCKET}/${key}"
    fi
    log "deleted s3://${BUCKET}/${key}"
  fi
done <<<"${old_keys}"
log "prune complete, retention ${RETENTION_DAYS} days"
log "backup complete dry_run=${DRY_RUN}"
