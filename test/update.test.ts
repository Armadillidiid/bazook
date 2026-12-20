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

const extractUpdate = (userData: string): string => {
  const startMarker = "cat > /opt/opencode/bin/update.sh <<'OPENCODE_FILE_EOF'\n";
  const start = userData.indexOf(startMarker);
  expect(start).toBeGreaterThanOrEqual(0);
  const bodyStart = start + startMarker.length;
  const end = userData.indexOf("\nOPENCODE_FILE_EOF\n", bodyStart);
  expect(end).toBeGreaterThan(bodyStart);
  return userData.slice(bodyStart, end);
};

describe("update.sh", () => {
  const update = extractUpdate(script);

  it("requires root and accepts an optional target version", () => {
    expect(update).toContain('if [ "$(id -u)" -ne 0 ]');
    expect(update).toContain('fail "must run as root"');
    expect(update).toContain('TARGET_VERSION="${1:-}"');
    expect(update).toContain('if [ "$#" -gt 1 ]');
    expect(update).toContain('at most one target version');
    expect(update).toContain('upgrade "${TARGET_VERSION}"');
  });

  it("proves the pinned curl install layout and target version", () => {
    expect(update).toContain('OPENCODE_BIN="/home/ubuntu/.opencode/bin/opencode"');
    expect(update).toContain("[ -x \"${OPENCODE_BIN}\" ]");
    expect(update).toContain("curl installer layout");
    expect(update).toContain("opencode_version");
    expect(update).toContain("--version");
    expect(update).toContain('expected_version="${TARGET_VERSION#v}"');
    expect(update).toContain('if [ "${updated_version}" != "${expected_version}" ]');
  });

  it("runs opencode upgrade as ubuntu with HOME and PATH set", () => {
    expect(update).toContain("runuser -u ubuntu -- env");
    expect(update).toContain("HOME=/home/ubuntu");
    expect(update).toContain(
      'PATH="/home/ubuntu/.opencode/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"',
    );
    expect(update).toContain('log "upgrading OpenCode as ${OPENCODE_USER} (HOME=${OPENCODE_HOME})"');
    expect(update).toContain('as_ubuntu "${OPENCODE_BIN}" upgrade');
    expect(update).not.toContain("--method");
  });

  it("reads the service password from the fetched secrets file without embedding it", () => {
    expect(update).toContain('SECRETS_FILE="/opt/opencode/secrets.env"');
    expect(update).toContain("/opt/opencode/secrets.env");
    expect(update).toContain('OPENCODE_PASSWORD="$(awk');
    expect(update).toContain("[ -n \"${OPENCODE_PASSWORD}\" ]");
    expect(update).not.toMatch(/OPENCODE_PASSWORD=[0-9a-f]{16,}/);
    expect(update).not.toContain('echo "${OPENCODE_PASSWORD}"');
  });

  it("restarts opencode.service and polls the authenticated health endpoint with a timeout", () => {
    expect(update).toContain('HEALTH_URL="http://127.0.0.1:49374/api/info"');
    expect(update).toContain("HEALTH_ATTEMPTS=60");
    expect(update).toContain("HEALTH_INTERVAL_SECONDS=2");
    expect(update).toContain('--user "opencode:${password}" "${HEALTH_URL}"');
    expect(update).toContain("systemctl restart opencode.service");
    expect(update.indexOf("upgrade")).toBeLessThan(
      update.indexOf("systemctl restart opencode.service"),
    );
    expect(update.indexOf("systemctl restart opencode.service")).toBeLessThan(
      update.indexOf('if ! wait_for_health "${OPENCODE_PASSWORD}"'),
    );
  });

  it("reports errors and helpful logs without leaving the operator guessing", () => {
    expect(update).toContain("journalctl -u opencode.service -n 100 --no-pager");
    expect(update).toContain("sudo systemctl status opencode-secrets.service");
    expect(update).toContain("opencode upgrade failed");
    expect(update).toContain("did not become healthy");
    expect(update).toContain("exit 1");
  });
});
