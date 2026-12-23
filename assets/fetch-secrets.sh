#!/bin/bash
set -euo pipefail

BUCKET="__BUCKET__"
REGION="__REGION__"
KEY="secrets.env"
TARGET="__OPENCODE_SECRETS_PATH__"
OBJECT="s3://${BUCKET}/${KEY}"
ATTEMPTS=40
SLEEP_SECONDS=15

wait_for_bucket() {
  for attempt in $(seq 1 "${ATTEMPTS}"); do
    if aws s3api head-bucket --bucket "${BUCKET}" --region "${REGION}" >/dev/null 2>&1; then
      return 0
    fi
    echo "[secrets] bucket ${BUCKET} not reachable yet (attempt ${attempt}/${ATTEMPTS})"
    sleep "${SLEEP_SECONDS}"
  done
  return 1
}

is_access_denied() {
  grep -Eiq "AccessDenied|Access Denied|403|Forbidden" <<<"$1"
}

run_s3_with_access_retry() {
  local label="$1"
  shift
  local attempt=0
  local output
  local status
  while true; do
    attempt=$((attempt + 1))
    if output="$("$@" 2>&1)"; then
      return 0
    else
      status=$?
    fi
    if ! is_access_denied "${output}"; then
      printf '%s\n' "${output}" >&2
      return "${status}"
    fi
    if [ "${attempt}" -ge "${ATTEMPTS}" ]; then
      echo "[secrets] ${label} failed after ${attempt} attempts: ${output}" >&2
      return 1
    fi
    echo "[secrets] ${label} access denied while permissions propagate (attempt ${attempt}/${ATTEMPTS}); retrying"
    sleep "${SLEEP_SECONDS}"
  done
}

umask 077
if ! wait_for_bucket; then
  echo "[secrets] bucket ${BUCKET} unreachable after $((ATTEMPTS * SLEEP_SECONDS)) seconds" >&2
  exit 1
fi

head_attempt=0
while true; do
  head_attempt=$((head_attempt + 1))
  if head_error=$(aws s3api head-object --bucket "${BUCKET}" --key "${KEY}" --region "${REGION}" 2>&1 >/dev/null); then
    if ! run_s3_with_access_retry "download ${OBJECT}" aws s3 cp "${OBJECT}" "${TARGET}" --region "${REGION}" >/dev/null; then
      echo "[secrets] cannot download ${OBJECT}" >&2
      exit 1
    fi
    echo "[secrets] downloaded from ${OBJECT}"
    break
  elif grep -q "(404)" <<<"${head_error}"; then
    echo "[secrets] no object at ${OBJECT}, generating new secrets"
    {
      echo "OPENCODE_PASSWORD=$(openssl rand -hex 32)"
    } > "${TARGET}"
    if ! run_s3_with_access_retry "upload ${OBJECT}" aws s3 cp "${TARGET}" "${OBJECT}" --region "${REGION}" >/dev/null; then
      echo "[secrets] cannot upload ${OBJECT}" >&2
      exit 1
    fi
    echo "[secrets] uploaded to ${OBJECT}"
    break
  elif is_access_denied "${head_error}" && [ "${head_attempt}" -lt "${ATTEMPTS}" ]; then
    echo "[secrets] access to ${OBJECT} denied while permissions propagate (attempt ${head_attempt}/${ATTEMPTS}); retrying"
    sleep "${SLEEP_SECONDS}"
  else
    echo "[secrets] cannot check ${OBJECT}: ${head_error}" >&2
    exit 1
  fi
done
chmod 600 "${TARGET}"
