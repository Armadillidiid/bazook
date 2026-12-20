import { describe, expect, it } from "vitest";
import { renderUserData } from "../lib/user-data.ts";

const script = renderUserData({
  hostname: "test.example.com",
  bucketName: "bazook-611411462849",
  region: "eu-west-2",
  opencodeVersion: "2.6.4",
  backupRetentionDays: 30,
  tlsMode: "auto",
});

const extractFetchSecrets = (userData: string): string => {
  const startMarker = "cat > /opt/opencode/bin/fetch-secrets.sh <<'OPENCODE_FILE_EOF'\n";
  const start = userData.indexOf(startMarker);
  expect(start).toBeGreaterThanOrEqual(0);
  const bodyStart = start + startMarker.length;
  const end = userData.indexOf("\nOPENCODE_FILE_EOF\n", bodyStart);
  expect(end).toBeGreaterThan(bodyStart);
  return userData.slice(bodyStart, end);
};

describe("fetch-secrets.sh", () => {
  const fetch = extractFetchSecrets(script);

  it("targets the private bucket, region, and secrets file", () => {
    expect(fetch).toContain('BUCKET="bazook-611411462849"');
    expect(fetch).toContain('REGION="eu-west-2"');
    expect(fetch).toContain('KEY="secrets.env"');
    expect(fetch).toContain('TARGET="/opt/opencode/secrets.env"');
    expect(fetch).toContain('OBJECT="s3://${BUCKET}/${KEY}"');
  });

  it("retries bucket availability before reading or writing secrets", () => {
    expect(fetch).toContain("ATTEMPTS=40");
    expect(fetch).toContain("SLEEP_SECONDS=15");
    expect(fetch).toContain(
      'aws s3api head-bucket --bucket "${BUCKET}" --region "${REGION}" >/dev/null 2>&1',
    );
    expect(fetch).toContain('sleep "${SLEEP_SECONDS}"');
    expect(fetch.indexOf("wait_for_bucket")).toBeLessThan(fetch.indexOf("head-object"));
    expect(fetch).toContain('exit 1');
  });

  it("downloads an existing secrets file instead of rotating it", () => {
    const downloadBranch = fetch.slice(
      fetch.indexOf("if head_error="),
      fetch.indexOf("elif grep"),
    );
    expect(downloadBranch).toContain(
      'head_error=$(aws s3api head-object --bucket "${BUCKET}" --key "${KEY}" --region "${REGION}" 2>&1 >/dev/null)',
    );
    expect(downloadBranch).toContain(
      'aws s3 cp "${OBJECT}" "${TARGET}" --region "${REGION}" >/dev/null',
    );
    expect(downloadBranch).toContain('echo "[secrets] downloaded from ${OBJECT}"');
    expect(downloadBranch).not.toContain("openssl");
    expect(downloadBranch).not.toContain('aws s3 cp "${TARGET}"');
  });

  it("generates OPENCODE_PASSWORD and uploads only when the object is absent", () => {
    const generateBranch = fetch.slice(fetch.indexOf("elif grep"), fetch.indexOf("\nelse"));
    expect(generateBranch).toContain('grep -q "(404)"');
    expect(generateBranch).toContain('echo "OPENCODE_PASSWORD=$(openssl rand -hex 32)"');
    expect(generateBranch).toContain(
      'aws s3 cp "${TARGET}" "${OBJECT}" --region "${REGION}" >/dev/null',
    );
    expect(generateBranch).toContain('echo "[secrets] uploaded to ${OBJECT}"');
    expect(fetch.match(/aws s3 cp "\${TARGET}" "\${OBJECT}"/g)).toHaveLength(1);
  });

  it("fails on errors other than a missing object", () => {
    expect(fetch).toContain('echo "[secrets] cannot check ${OBJECT}: ${head_error}" >&2');
  });

  it("writes with restrictive permissions and no embedded secret value", () => {
    expect(fetch).toContain("umask 077");
    expect(fetch).toContain('chmod 600 "${TARGET}"');
    expect(fetch.match(/OPENCODE_PASSWORD=/g)).toHaveLength(1);
    expect(fetch).not.toMatch(/OPENCODE_PASSWORD=[0-9a-f]{16,}/);
  });
});
