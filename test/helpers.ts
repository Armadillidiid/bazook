import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { expect } from "vitest";
import { renderUserData } from "../lib/user-data/render.ts";
import type { UserDataValues } from "../lib/user-data/types.ts";

export const USER_DATA_FIXTURE: UserDataValues = {
  hostname: "test.example.com",
  bucketName: "opencode-lightsail-123456789012",
  region: "eu-west-2",
  opencodeVersion: "2.6.4",
  backupRetentionDays: 30,
  tlsMode: "auto",
};

export const renderFixture = (
  overrides: Partial<UserDataValues> = {},
): string => renderUserData({ ...USER_DATA_FIXTURE, ...overrides });

export const readAsset = (name: string): string =>
  readFileSync(
    fileURLToPath(new URL(`../assets/${name}`, import.meta.url)),
    "utf8",
  );

export const assertShellSyntax = (
  shell: "sh" | "bash",
  script: string,
): void => {
  const result = spawnSync(shell, ["-n"], { input: script, encoding: "utf8" });
  if (result.error) throw result.error;
  expect({ status: result.status, stderr: result.stderr }).toEqual({
    status: 0,
    stderr: "",
  });
};

const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const extractInstalledFile = (
  script: string,
  target: string,
): string => {
  const header = script.match(
    new RegExp(`^cat > ${escapeRegExp(target)} <<'([^']+)'$`, "m"),
  );
  expect(header).not.toBeNull();
  if (!header) throw new Error(`Installed file header not found for ${target}`);
  const marker = header[1];
  const bodyStart = header.index! + header[0].length + 1;
  const endMarker = `\n${marker}\n`;
  const end = script.indexOf(endMarker, bodyStart);
  expect(end).toBeGreaterThan(bodyStart);
  return script.slice(bodyStart, end);
};

export const extractBootstrap = (script: string): string =>
  extractInstalledFile(script, "/usr/local/sbin/opencode-bootstrap.sh");

export const decodeUserData = (raw: unknown): string => {
  expect(typeof raw).toBe("string");
  if (typeof raw !== "string")
    throw new Error("Expected user data to be a string");
  const userData = raw;
  const match = userData.match(
    /^#!\/bin\/sh\nset -eu\necho '([A-Za-z0-9+/=]+)' \| base64 -d \| gzip -dc > \/usr\/local\/sbin\/opencode-user-data\.sh\nchmod 0700 \/usr\/local\/sbin\/opencode-user-data\.sh\nexec \/bin\/sh \/usr\/local\/sbin\/opencode-user-data\.sh\n$/,
  );
  if (!match) return userData;
  return gunzipSync(Buffer.from(match[1], "base64")).toString("utf8");
};
