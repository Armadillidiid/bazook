import { describe, expect, it } from "vitest";
import { DEPLOYMENT } from "../../lib/deployment/constants.ts";
import { INSTALLED_FILES } from "../../lib/user-data/manifest.ts";
import { extractInstalledFile, readAsset, renderFixture } from "../helpers.ts";

describe("deployment constants", () => {
  it("defines shared deployment identity and paths", () => {
    expect(DEPLOYMENT).toMatchObject({
      port: 49374,
      user: "ubuntu",
      home: "/home/ubuntu",
      workspace: "/home/ubuntu/workspace",
      opencodeBin: "/home/ubuntu/.opencode/bin/opencode",
      baseDir: "/opt/opencode",
      binDir: "/opt/opencode/bin",
      backupDir: "/opt/opencode/backups",
      secretsPath: "/opt/opencode/secrets.env",
      commonScriptPath: "/opt/opencode/bin/opencode-common.sh",
      caddyfilePath: "/etc/caddy/Caddyfile",
      configDir: "/home/ubuntu/.config/opencode",
      dbPath: "/home/ubuntu/.local/share/opencode/opencode.db",
    });
  });

  it("installs the shared helper and deployment targets from the manifest", () => {
    expect(INSTALLED_FILES).toContainEqual({
      asset: "opencode-common.sh",
      target: DEPLOYMENT.commonScriptPath,
      mode: "0644",
    });
    expect(INSTALLED_FILES).toContainEqual({
      asset: "fetch-secrets.sh",
      target: `${DEPLOYMENT.binDir}/fetch-secrets.sh`,
      mode: "0750",
    });
    expect(INSTALLED_FILES).toContainEqual({
      asset: "update.sh",
      target: `${DEPLOYMENT.binDir}/update.sh`,
      mode: "0750",
    });
    expect(INSTALLED_FILES).toContainEqual({
      asset: "backup-sync.sh",
      target: `${DEPLOYMENT.binDir}/backup-sync.sh`,
      mode: "0750",
    });
    expect(INSTALLED_FILES).toContainEqual({
      asset: "motd",
      target: "/etc/update-motd.d/99-opencode-lightsail",
      mode: "0755",
    });
    expect(INSTALLED_FILES).toContainEqual({
      asset: "Caddyfile",
      target: DEPLOYMENT.caddyfilePath,
      mode: "0644",
      tlsVariant: { auto: "Caddyfile", http: "Caddyfile.http" },
    });
  });

  it("keeps deployment literals as tokens in rendered assets", () => {
    for (const asset of [
      "bootstrap.sh",
      "opencode-common.sh",
      "update.sh",
      "backup-sync.sh",
      "fetch-secrets.sh",
      "opencode.service",
      "opencode-secrets.service",
      "opencode-backup.cron",
      "motd",
      "Caddyfile",
      "Caddyfile.http",
    ]) {
      const content = readAsset(asset);
      expect(content).not.toContain(String(DEPLOYMENT.port));
      expect(content).not.toContain(DEPLOYMENT.home);
      expect(content).not.toContain(DEPLOYMENT.baseDir);
    }
    expect(readAsset("Caddyfile")).toContain("__OPENCODE_PORT__");
    expect(readAsset("opencode-common.sh")).toContain("__OPENCODE_PORT__");
    expect(readAsset("bootstrap.sh")).toContain("__COMMON_HELPERS__");
  });

  it("renders the shared deployment values into installed files", () => {
    const script = renderFixture();
    const caddyfile = extractInstalledFile(script, DEPLOYMENT.caddyfilePath);
    expect(caddyfile).toContain(`reverse_proxy 127.0.0.1:${DEPLOYMENT.port} {`);
    expect(script).toContain(
      `HEALTH_URL="http://127.0.0.1:${DEPLOYMENT.port}/api/info"`,
    );
    expect(script).toContain(`WorkingDirectory=${DEPLOYMENT.workspace}`);
    expect(script).toContain(`ExecStart=${DEPLOYMENT.opencodeBin} serve --service`);
    expect(script).toContain(`ExecStart=${DEPLOYMENT.binDir}/fetch-secrets.sh`);
    expect(script).toContain(`source ${DEPLOYMENT.commonScriptPath}`);
  });
});
