import { describe, expect, it } from "vitest";
import { DEPLOYMENT } from "../../lib/deployment/constants.ts";
import { extractInstalledFile, renderFixture } from "../helpers.ts";

const script = renderFixture();
const helper = extractInstalledFile(script, DEPLOYMENT.commonScriptPath);

describe("update.sh", () => {
  const update = extractInstalledFile(script, "/opt/opencode/bin/update.sh");

  it("requires root and accepts an optional target version", () => {
    expect(update).toContain('if [ "$(id -u)" -ne 0 ]');
    expect(update).toContain('fail "must run as root"');
    expect(update).toContain('TARGET_VERSION="${1:-}"');
    expect(update).toContain('if [ "$#" -gt 1 ]');
    expect(update).toContain("at most one target version");
    expect(update).toContain('upgrade "${TARGET_VERSION}"');
  });

  it("sources the installed shared helper instead of duplicating it", () => {
    expect(update).toContain(`source ${DEPLOYMENT.commonScriptPath}`);
    for (const definition of [
      "as_ubuntu()",
      "opencode_version()",
      "read_opencode_password()",
      "wait_for_health()",
    ]) {
      expect(update).not.toContain(definition);
      expect(helper).toContain(definition);
    }
    expect(helper.match(/as_ubuntu\(\)/g)).toHaveLength(1);
    expect(helper.match(/opencode_version\(\)/g)).toHaveLength(1);
    expect(helper.match(/read_opencode_password\(\)/g)).toHaveLength(1);
    expect(helper.match(/wait_for_health\(\)/g)).toHaveLength(1);
  });

  it("proves the pinned curl install layout and target version", () => {
    expect(update).toContain(`OPENCODE_BIN="${DEPLOYMENT.opencodeBin}"`);
    expect(update).toContain('[ -x "${OPENCODE_BIN}" ]');
    expect(update).toContain("curl installer layout");
    expect(update).toContain("opencode_version");
    expect(helper).toContain("--version");
    expect(update).toContain('expected_version="${TARGET_VERSION#v}"');
    expect(update).toContain('if [ "${updated_version}" != "${expected_version}" ]');
  });

  it("runs opencode upgrade as ubuntu with HOME and PATH set", () => {
    expect(helper).toContain("runuser -u ubuntu -- env");
    expect(helper).toContain(`HOME=${DEPLOYMENT.home}`);
    expect(helper).toContain(
      `PATH="${DEPLOYMENT.opencodeInstallBinDir}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"`,
    );
    expect(update).toContain('log "upgrading OpenCode as ${OPENCODE_USER} (HOME=${OPENCODE_HOME})"');
    expect(update).toContain('as_ubuntu "${OPENCODE_BIN}" upgrade');
    expect(update).not.toContain("--method");
  });

  it("reads the service password from the fetched secrets file without embedding it", () => {
    expect(update).toContain(`SECRETS_FILE="${DEPLOYMENT.secretsPath}"`);
    expect(update).toContain(DEPLOYMENT.secretsPath);
    expect(update).toContain('OPENCODE_PASSWORD="$(read_opencode_password "${SECRETS_FILE}")"');
    expect(update).toContain('[ -n "${OPENCODE_PASSWORD}" ]');
    expect(helper).toContain(
      "awk '/^OPENCODE_PASSWORD=/{sub(/^OPENCODE_PASSWORD=/, \"\"); print; exit}' \"${file}\"",
    );
    expect(update).not.toMatch(/OPENCODE_PASSWORD=[0-9a-f]{16,}/);
    expect(update).not.toContain('echo "${OPENCODE_PASSWORD}"');
  });

  it("restarts opencode.service and polls the authenticated health endpoint with a timeout", () => {
    expect(helper).toContain(
      `HEALTH_URL="http://127.0.0.1:${DEPLOYMENT.port}/api/info"`,
    );
    expect(helper).toContain("HEALTH_ATTEMPTS=60");
    expect(helper).toContain("HEALTH_INTERVAL_SECONDS=2");
    expect(helper).toContain('--user "opencode:${password}" "${HEALTH_URL}"');
    expect(helper).toContain('for attempt in $(seq 1 "${attempts}")');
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
