import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENVIRONMENT, envConfig } from "../../lib/config/environment.ts";
import { loadConfig } from "../../lib/config/load-config.ts";

const TEST_ACCOUNT = "123456789012";

const reader = (values: Record<string, unknown>) => (key: string) =>
  values[key];

describe("loadConfig", () => {
  beforeEach(() => {
    vi.stubEnv("CDK_DEFAULT_ACCOUNT", TEST_ACCOUNT);
    vi.stubEnv("CDK_DEFAULT_REGION", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the resolved defaults when no context is set", () => {
    const config = loadConfig(reader({}));
    expect(config).toEqual({
      hostname: "opencode.example.com",
      instanceName: "opencode-lightsail",
      bundleId: "medium_3_0",
      blueprintId: "ubuntu_24_04",
      availabilityZone: "eu-west-2a",
      opencodeVersion: "2.6.4",
      region: "eu-west-2",
      dns: { mode: "manual" },
      tlsMode: "auto",
      recordName: "opencode.example.com",
      bucketName: "opencode-lightsail-123456789012",
      backupRetentionDays: 30,
    });
  });

  it("resolves the production environment from CDK environment variables", () => {
    expect(envConfig[ENVIRONMENT.PRODUCTION].env).toEqual({
      account: TEST_ACCOUNT,
      region: "eu-west-2",
    });

    vi.stubEnv("CDK_DEFAULT_REGION", "us-east-1");
    expect(envConfig[ENVIRONMENT.PRODUCTION].env).toEqual({
      account: TEST_ACCOUNT,
      region: "us-east-1",
    });
  });

  it("fails clearly when CDK_DEFAULT_ACCOUNT is missing or blank", () => {
    vi.stubEnv("CDK_DEFAULT_ACCOUNT", undefined);
    expect(() => loadConfig(reader({}))).toThrow(/CDK_DEFAULT_ACCOUNT/);
    expect(() => envConfig[ENVIRONMENT.PRODUCTION]).toThrow(
      /CDK_DEFAULT_ACCOUNT/,
    );

    vi.stubEnv("CDK_DEFAULT_ACCOUNT", "   ");
    expect(() => loadConfig(reader({}))).toThrow(/CDK_DEFAULT_ACCOUNT/);
  });

  it("derives the default bucket name from project and CDK_DEFAULT_ACCOUNT", () => {
    vi.stubEnv("CDK_DEFAULT_ACCOUNT", "987654321098");
    expect(loadConfig(reader({})).bucketName).toBe(
      "opencode-lightsail-987654321098",
    );
    expect(loadConfig(reader({ instanceName: "custom-box" })).bucketName).toBe(
      "opencode-lightsail-987654321098",
    );
  });

  it("applies context overrides", () => {
    const config = loadConfig(
      reader({
        hostname: "test.example.com",
        instanceName: "custom-box",
        bundleId: "large_3_0",
        blueprintId: "ubuntu_22_04",
        availabilityZone: "eu-west-2b",
        opencodeVersion: "2.7.0",
      }),
    );
    expect(config).toEqual({
      hostname: "test.example.com",
      instanceName: "custom-box",
      bundleId: "large_3_0",
      blueprintId: "ubuntu_22_04",
      availabilityZone: "eu-west-2b",
      opencodeVersion: "2.7.0",
      region: "eu-west-2",
      dns: { mode: "manual" },
      tlsMode: "auto",
      recordName: "test.example.com",
      bucketName: "opencode-lightsail-123456789012",
      backupRetentionDays: 30,
    });
  });

  it("rejects null and empty explicit values instead of coalescing them", () => {
    for (const [key, value] of [
      ["hostname", ""],
      ["hostname", null],
      ["instanceName", ""],
      ["instanceName", null],
      ["bundleId", ""],
      ["blueprintId", ""],
      ["availabilityZone", null],
      ["opencodeVersion", null],
      ["dnsMode", ""],
      ["tlsMode", null],
      ["backupRetentionDays", null],
    ] as const) {
      expect(() => loadConfig(reader({ [key]: value }))).toThrow(
        new RegExp(`Context "${key}"`),
      );
    }
  });

  it("accepts numeric and numeric-string backup retention overrides", () => {
    expect(
      loadConfig(reader({ backupRetentionDays: 7 })).backupRetentionDays,
    ).toBe(7);
    expect(
      loadConfig(reader({ backupRetentionDays: "14" })).backupRetentionDays,
    ).toBe(14);
    expect(
      loadConfig(reader({ backupRetentionDays: "1" })).backupRetentionDays,
    ).toBe(1);
    expect(
      loadConfig(reader({ backupRetentionDays: 3650 })).backupRetentionDays,
    ).toBe(3650);
  });

  it("rejects invalid backup retention values", () => {
    for (const backupRetentionDays of [
      0,
      -1,
      1.5,
      "0",
      "-3",
      "1.5",
      "abc",
      "30days",
      " 30",
      "",
      3651,
      "3651",
      true,
      {},
    ]) {
      expect(() => loadConfig(reader({ backupRetentionDays }))).toThrow(
        /Context "backupRetentionDays"/,
      );
    }
  });

  it("accepts Route 53 DNS mode with a hosted zone and record name", () => {
    const config = loadConfig(
      reader({
        hostname: "opencode.example.com",
        dnsMode: "route53",
        hostedZoneId: "Z1234567890ABC",
        recordName: "box.example.com",
      }),
    );
    expect(config.dns).toEqual({
      mode: "route53",
      hostedZoneId: "Z1234567890ABC",
    });
    expect(config.recordName).toBe("box.example.com");
  });

  it("defaults the record name to the configured hostname", () => {
    const config = loadConfig(reader({ hostname: "box.example.com" }));
    expect(config.recordName).toBe("box.example.com");
    expect(
      loadConfig(
        reader({ hostname: "box.example.com", recordName: "app.example.com" }),
      ).recordName,
    ).toBe("app.example.com");
  });

  it("rejects unknown DNS modes", () => {
    for (const dnsMode of ["cloudflare", "Route53", "automatic", "MANUAL"]) {
      expect(() => loadConfig(reader({ dnsMode }))).toThrow(
        /Context "dnsMode"/,
      );
    }
    expect(() => loadConfig(reader({ dnsMode: 42 }))).toThrow(/dnsMode/);
  });

  it("accepts auto and http TLS modes", () => {
    expect(loadConfig(reader({})).tlsMode).toBe("auto");
    expect(loadConfig(reader({ tlsMode: "auto" })).tlsMode).toBe("auto");
    expect(loadConfig(reader({ tlsMode: "http" })).tlsMode).toBe("http");
  });

  it("rejects unknown TLS modes", () => {
    for (const tlsMode of ["https", "AUTO", "HTTP", "letsencrypt", "none"]) {
      expect(() => loadConfig(reader({ tlsMode }))).toThrow(
        /Context "tlsMode"/,
      );
    }
    expect(() => loadConfig(reader({ tlsMode: 42 }))).toThrow(/tlsMode/);
    expect(() => loadConfig(reader({ tlsMode: true }))).toThrow(/tlsMode/);
  });

  it("requires a hosted zone id in Route 53 mode", () => {
    expect(() => loadConfig(reader({ dnsMode: "route53" }))).toThrow(
      /Context "hostedZoneId" is required when dnsMode is "route53"/,
    );
  });

  it("rejects malformed hosted zone ids in both DNS modes", () => {
    for (const hostedZoneId of [
      "Z",
      "1234567890ABC",
      "z1234567890abc",
      "Z123/abc",
      "/hostedzone/Z123",
      "Z123 abc",
      "",
    ]) {
      expect(() =>
        loadConfig(reader({ dnsMode: "route53", hostedZoneId })),
      ).toThrow(/Context "hostedZoneId"/);
      expect(() =>
        loadConfig(reader({ dnsMode: "manual", hostedZoneId })),
      ).toThrow(/Context "hostedZoneId"/);
    }
    expect(() => loadConfig(reader({ hostedZoneId: 123 }))).toThrow(
      /hostedZoneId/,
    );
  });

  it("rejects malformed record names", () => {
    for (const recordName of [
      "https://app.example.com",
      "app",
      "app.example.com.",
      "App.Example.com",
      "app_example.com",
      "app.example.com/path",
      "",
    ]) {
      expect(() => loadConfig(reader({ recordName }))).toThrow(
        /Context "recordName"/,
      );
    }
    expect(() => loadConfig(reader({ recordName: 42 }))).toThrow(/recordName/);
    expect(() => loadConfig(reader({ recordName: null }))).toThrow(
      /Context "recordName"/,
    );
  });

  it("accepts optional DNS settings in manual mode but validates them", () => {
    const config = loadConfig(
      reader({
        dnsMode: "manual",
        hostedZoneId: "Z1234567890ABC",
        recordName: "box.example.com",
      }),
    );
    expect(config.dns).toEqual({ mode: "manual" });
    expect(config.recordName).toBe("box.example.com");
  });

  it("rejects a hostname with a scheme", () => {
    expect(() =>
      loadConfig(reader({ hostname: "https://opencode.example.com" })),
    ).toThrow(/Context "hostname"/);
  });

  it("rejects an invalid instance name", () => {
    expect(() => loadConfig(reader({ instanceName: "Not_Valid" }))).toThrow(
      /Context "instanceName"/,
    );
  });

  it("rejects malformed bundle and blueprint ids", () => {
    expect(() => loadConfig(reader({ bundleId: "medium" }))).toThrow(
      /Context "bundleId"/,
    );
    expect(() => loadConfig(reader({ blueprintId: "ubuntu 24.04" }))).toThrow(
      /Context "blueprintId"/,
    );
  });

  it("rejects a non-string context value", () => {
    expect(() => loadConfig(reader({ bundleId: 42 }))).toThrow(
      /Context "bundleId"/,
    );
    expect(() => loadConfig(reader({ hostname: 42 }))).toThrow(
      /Context "hostname"/,
    );
  });

  it("accepts prerelease OpenCode version overrides", () => {
    expect(
      loadConfig(reader({ opencodeVersion: "2.7.0-beta.1" })).opencodeVersion,
    ).toBe("2.7.0-beta.1");
  });

  it("rejects non-semantic OpenCode versions", () => {
    for (const opencodeVersion of [
      "latest",
      "2.6",
      "v2.6.4",
      "2.6.4 beta",
      "../2.6.4",
      "2.6.4;rm",
      "",
    ]) {
      expect(() => loadConfig(reader({ opencodeVersion }))).toThrow(
        /Context "opencodeVersion"/,
      );
    }
  });

  it("rejects a non-string OpenCode version override", () => {
    expect(() => loadConfig(reader({ opencodeVersion: 264 }))).toThrow(
      /Context "opencodeVersion"/,
    );
  });

  it("rejects an availability zone outside the resolved region", () => {
    expect(() =>
      loadConfig(reader({ availabilityZone: "us-east-1a" })),
    ).toThrow(
      /Context "availabilityZone" must be an availability zone in eu-west-2/,
    );
  });

  it("resolves the deployment region and account-scoped default bucket name", () => {
    expect(loadConfig(reader({})).region).toBe("eu-west-2");
    expect(loadConfig(reader({})).availabilityZone).toBe("eu-west-2a");
    expect(loadConfig(reader({ instanceName: "custom-box" })).bucketName).toBe(
      `opencode-lightsail-${TEST_ACCOUNT}`,
    );
  });

  it("uses CDK_DEFAULT_REGION and derives the default availability zone from it", () => {
    vi.stubEnv("CDK_DEFAULT_REGION", "us-east-1");
    const config = loadConfig(reader({}));
    expect(config.region).toBe("us-east-1");
    expect(config.availabilityZone).toBe("us-east-1a");
    expect(
      loadConfig(reader({ availabilityZone: "us-east-1c" })).availabilityZone,
    ).toBe("us-east-1c");
    expect(() =>
      loadConfig(reader({ availabilityZone: "eu-west-2a" })),
    ).toThrow(
      /Context "availabilityZone" must be an availability zone in us-east-1/,
    );
  });

  it("falls back to eu-west-2 when CDK_DEFAULT_REGION is unset or empty", () => {
    expect(loadConfig(reader({})).region).toBe("eu-west-2");
    vi.stubEnv("CDK_DEFAULT_REGION", "   ");
    expect(loadConfig(reader({})).region).toBe("eu-west-2");
  });

  it("accepts a valid bucket name override", () => {
    const config = loadConfig(reader({ bucketName: "my-opencode-bucket-01" }));
    expect(config.bucketName).toBe("my-opencode-bucket-01");
  });

  it("rejects invalid bucket name overrides", () => {
    for (const bucketName of [
      "ab",
      "Uppercase-Bucket",
      "has_underscore",
      "-leading",
      "trailing-",
      "a".repeat(64),
      "",
    ]) {
      expect(() => loadConfig(reader({ bucketName }))).toThrow(
        /Context "bucketName"/,
      );
    }
  });

  it("rejects a non-string bucket name override", () => {
    expect(() => loadConfig(reader({ bucketName: 42 }))).toThrow(
      /Context "bucketName"/,
    );
    expect(() => loadConfig(reader({ bucketName: null }))).toThrow(
      /Context "bucketName"/,
    );
  });

  it("keeps the derived bucket name independent of a long instance name", () => {
    const instanceName = "a".repeat(60);
    expect(loadConfig(reader({ instanceName })).bucketName).toBe(
      `opencode-lightsail-${TEST_ACCOUNT}`,
    );
    expect(
      loadConfig(reader({ instanceName, bucketName: "custom-bucket-123" }))
        .bucketName,
    ).toBe("custom-bucket-123");
  });
});
