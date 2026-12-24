import { describe, expect, it } from "vitest";
import { DEPLOYMENT } from "../../lib/deployment/constants.ts";
import {
  assertShellSyntax,
  extractInstalledFile,
  readAsset,
  renderFixture,
} from "../helpers.ts";

const MOTD_TARGET = "/etc/update-motd.d/99-opencode-lightsail";

describe("motd", () => {
  const script = renderFixture();
  const motd = extractInstalledFile(script, MOTD_TARGET);

  it("shows access details, live status, workspace, and pairing instructions", () => {
    expect(motd).toContain(`OPENCODE_BIN="${DEPLOYMENT.opencodeBin}"`);
    expect(motd).toContain(
      'OPENCODE_PASSWORD_FILE="/opt/opencode/secrets.env"',
    );
    expect(motd).toContain('OPENCODE_WORKSPACE="/home/ubuntu/workspace"');
    expect(motd).toContain('FALLBACK_VERSION="2.6.4"');
    expect(motd).toContain('TLS_MODE="auto"');
    expect(motd).toContain('HOSTNAME_VALUE="test.example.com"');
    expect(motd).toContain("OpenCode URL:");
    expect(motd).toContain("Server Password:");
    expect(motd).toContain("Service Status:");
    expect(motd).toContain("Workspace:");
    expect(motd).toContain("opencode.service");
    expect(motd).toContain("caddy.service");
    expect(motd).toContain("opencode pair --url");
    expect(motd).toContain("OPENCODE_PASSWORD='<server-password>'");
    expect(motd).toContain("https://%s");
    expect(motd).toContain("systemctl is-active");
  });

  it("reads the password at login and embeds no secret values", () => {
    expect(motd).toContain(
      "awk '/^OPENCODE_PASSWORD=/{sub(/^OPENCODE_PASSWORD=/, \"\"); print; exit}'",
    );
    expect(motd).not.toMatch(/OPENCODE_PASSWORD=[0-9a-f]{16,}/);
    expect(script).not.toMatch(/OPENCODE_PASSWORD=[0-9a-f]{16,}/);
    expect(motd).toContain("read_version");
    expect(motd).toContain("opencode_version");
  });

  it("uses the runtime public IP in http TLS mode and falls back to hostname", () => {
    const httpMotd = extractInstalledFile(
      renderFixture({ tlsMode: "http" }),
      MOTD_TARGET,
    );
    expect(httpMotd).toContain('TLS_MODE="http"');
    expect(httpMotd).toContain(
      "http://169.254.169.254/latest/meta-data/public-ipv4",
    );
    expect(httpMotd).toContain("http://%s");
    expect(httpMotd).toContain("printf 'http://%s' \"${HOSTNAME_VALUE}\"");
  });

  it("does not expand an asset into duplicated bootstrap content", () => {
    expect(
      script.match(/cat > \/etc\/update-motd\.d\/99-opencode-lightsail/g),
    ).toHaveLength(1);
    expect(script.match(/MOTD%s  %sOpenCode %s%s/g)).toHaveLength(1);
  });

  it("passes shell syntax checks", () => {
    assertShellSyntax("bash", readAsset("motd"));
    assertShellSyntax("bash", motd);
  });
});
