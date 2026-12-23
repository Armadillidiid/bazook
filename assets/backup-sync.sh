#!/bin/bash
set -euo pipefail
umask 077

# Workspace backups are an explicit non-goal: workspace recovery is canonical
# through upstream git remotes. This job backs up only OpenCode state and config.

BUCKET="__BUCKET__"
REGION="__REGION__"
RETENTION_DAYS="${RETENTION_DAYS:-__BACKUP_RETENTION_DAYS__}"
DRY_RUN="${DRY_RUN:-0}"
DB_PATH="${DB_PATH:-__OPENCODE_DB_PATH__}"
CONFIG_DIR="${CONFIG_DIR:-__OPENCODE_CONFIG_DIR__}"
BACKUP_DIR="${BACKUP_DIR:-__OPENCODE_BACKUP_DIR__}"
PREFIX="backups/"
LOG="__OPENCODE_BACKUP_LOG__"

log() { printf '%s [backup] %s\n' "$(date -u +%FT%TZ)" "$*" | tee -a "${LOG}"; }
fail() {
  log "ERROR: $*" >&2
  exit 1
}

newest_local_stamp() {
  local kind="$1"
  local newest=""
  local path base stamp
  shopt -s nullglob
  if [ "${kind}" = "db" ]; then
    for path in "${BACKUP_DIR}"/opencode-db-*.db; do
      base="$(basename "${path}")"
      if [[ "${base}" =~ ^opencode-db-([0-9]{8}T[0-9]{6}Z)\.db$ ]]; then
        stamp="${BASH_REMATCH[1]}"
        if [ -z "${newest}" ] || [[ "${stamp}" > "${newest}" ]]; then
          newest="${stamp}"
        fi
      fi
    done
  else
    for path in "${BACKUP_DIR}"/opencode-config-*.tar.gz; do
      base="$(basename "${path}")"
      if [[ "${base}" =~ ^opencode-config-([0-9]{8}T[0-9]{6}Z)\.tar\.gz$ ]]; then
        stamp="${BASH_REMATCH[1]}"
        if [ -z "${newest}" ] || [[ "${stamp}" > "${newest}" ]]; then
          newest="${stamp}"
        fi
      fi
    done
  fi
  printf '%s' "${newest}"
}

protected_local_artifact() {
  local name="$1"
  local stamp=""
  if [[ "${name}" =~ ^opencode-db-([0-9]{8}T[0-9]{6}Z)\.db$ ]]; then
    stamp="${BASH_REMATCH[1]}"
  elif [[ "${name}" =~ ^opencode-config-([0-9]{8}T[0-9]{6}Z)\.tar\.gz$ ]]; then
    stamp="${BASH_REMATCH[1]}"
  else
    return 1
  fi
  if [ -n "${newest_local_db_stamp}" ] && [ "${stamp}" = "${newest_local_db_stamp}" ]; then
    return 0
  fi
  if [ -n "${newest_local_config_stamp}" ] && [ "${stamp}" = "${newest_local_config_stamp}" ]; then
    return 0
  fi
  return 1
}

verify_upload() {
  local artifact="$1"
  local key="${PREFIX}$(basename "${artifact}")"
  local expected_size remote_size head_json
  if ! expected_size="$(stat -c %s "${artifact}")"; then
    fail "upload verification failed: cannot read local size of ${artifact}"
  fi
  if ! head_json="$(aws s3api head-object --bucket "${BUCKET}" --key "${key}" --region "${REGION}" --output json)"; then
    fail "upload verification failed: cannot read s3://${BUCKET}/${key} after sync"
  fi
  if ! remote_size="$(printf '%s\n' "${head_json}" | jq -er '.ContentLength')"; then
    fail "upload verification failed: cannot read ContentLength for s3://${BUCKET}/${key}"
  fi
  if [ "${remote_size}" != "${expected_size}" ]; then
    fail "upload verification failed: s3://${BUCKET}/${key} is ${remote_size} bytes, expected ${expected_size}"
  fi
  log "verified upload s3://${BUCKET}/${key} (${remote_size} bytes)"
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
created_artifacts=()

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
  created_artifacts+=("${DB_ARTIFACT}")
  if [ -f "${DB_PATH}" ]; then
    log "dry-run: source database present at ${DB_PATH}"
  else
    log "dry-run: WARN source database missing at ${DB_PATH}"
  fi
  if [ "${#config_files[@]}" -gt 0 ]; then
    log "dry-run: would include config files: ${config_files[*]}"
    created_artifacts+=("${CONFIG_ARTIFACT}")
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
  created_artifacts+=("${DB_ARTIFACT}")

  if [ "${#config_files[@]}" -gt 0 ]; then
    log "archiving non-secret config files: ${config_files[*]}"
    if ! tar -czf "${CONFIG_TMP}" --exclude=service.json --exclude=cli.json -C "${CONFIG_DIR}" "${config_files[@]}"; then
      fail "failed to archive OpenCode config from ${CONFIG_DIR}"
    fi
    chmod 0600 "${CONFIG_TMP}"
    mv -f "${CONFIG_TMP}" "${CONFIG_ARTIFACT}"
    created_artifacts+=("${CONFIG_ARTIFACT}")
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

if [ "${DRY_RUN}" = "1" ]; then
  for artifact in "${created_artifacts[@]}"; do
    log "dry-run: would verify upload s3://${BUCKET}/${PREFIX}$(basename "${artifact}")"
  done
else
  for artifact in "${created_artifacts[@]}"; do
    verify_upload "${artifact}"
  done
  log "upload verification complete for stamp ${STAMP}"
fi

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
  def artifact_stamp:
    capture("^backups/opencode-(db|config)-(?<stamp>[0-9]{8}T[0-9]{6}Z)\\.").stamp;
  def artifact_kind:
    if endswith(".db") then "db" else "config" end;
  (.Contents // []) as $contents
  | ($contents
     | map(select(.Key != "secrets.env"))
     | map(select(.Key | test("^backups/(opencode-db-[0-9]{8}T[0-9]{6}Z\\.db|opencode-config-[0-9]{8}T[0-9]{6}Z\\.tar\\.gz)$")))
     | map({stamp: (.Key | artifact_stamp), kind: (.Key | artifact_kind)})) as $artifacts
  | ($artifacts | map(select(.kind == "db") | .stamp) | max) as $newest_db
  | ($artifacts | map(select(.kind == "config") | .stamp) | max) as $newest_config
  | $contents[]
  | select((.LastModified | normalize_ts | fromdateiso8601) < ($cutoff | fromdateiso8601))
  | select(.Key | test("^backups/(opencode-db-[0-9]{8}T[0-9]{6}Z\\.db|opencode-config-[0-9]{8}T[0-9]{6}Z\\.tar\\.gz)$"))
  | select(.Key != "secrets.env")
  | select((.Key | artifact_stamp) != $newest_db and (.Key | artifact_stamp) != $newest_config)
  | .Key
')"; then
  fail "failed to parse bucket listing for retention pruning"
fi

log "pruning local backups older than ${RETENTION_DAYS} days in ${BACKUP_DIR}"
newest_local_db_stamp="$(newest_local_stamp db)"
newest_local_config_stamp="$(newest_local_stamp config)"
while IFS= read -r -d '' old_file; do
  base_name="$(basename "${old_file}")"
  if ! [[ "${base_name}" =~ ^(opencode-db-[0-9]{8}T[0-9]{6}Z\.db|opencode-config-[0-9]{8}T[0-9]{6}Z\.tar\.gz)$ ]]; then
    log "retention: ignoring unexpected file ${old_file}"
    continue
  fi
  if protected_local_artifact "${base_name}"; then
    log "retention: keeping newest valid artifact set file ${old_file}"
    continue
  fi
  if [ "${DRY_RUN}" = "1" ]; then
    log "dry-run: would delete local ${old_file}"
  else
    rm -f "${old_file}"
    log "deleted local ${old_file}"
  fi
done < <(find "${BACKUP_DIR}" -maxdepth 1 -type f \( -name 'opencode-db-*.db' -o -name 'opencode-config-*.tar.gz' \) -mtime +"${RETENTION_DAYS}" -print0 2>/dev/null || true)

while IFS= read -r key; do
  if [ -z "${key}" ]; then
    continue
  fi
  if [ "${key}" = "secrets.env" ] || ! [[ "${key}" =~ ^backups/(opencode-db-[0-9]{8}T[0-9]{6}Z\.db|opencode-config-[0-9]{8}T[0-9]{6}Z\.tar\.gz)$ ]]; then
    log "retention: keeping protected or unrelated object s3://${BUCKET}/${key}"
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
