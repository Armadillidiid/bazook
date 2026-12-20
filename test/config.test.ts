import { describe, expect, it } from "vitest";
import { ENVIRONMENT } from "../lib/constant.ts";
import { envConfig, loadConfig } from "../lib/config.ts";

const reader = (values: Record<string, unknown>) => (key: string) => values[key];

describe("loadConfig", () => {
  it("returns the defaults when no context is set", () => {
    const config = loadConfig(reader({}));
    expect(config).toEqual({
      hostname: "opencode.akronrealty.co",
      instanceName: "bazook",
      bundleId: "medium_3_0",
      blueprintId: "ubuntu_24_04",
      availabilityZone: "eu-west-2a",
      opencodeVersion: "2.6.4",
      dnsMode: "manual",
      tlsMode: "auto",
      recordName: "opencode.akronrealty.co",
      backupRetentionDays: 30,
    });
    expect(config.hostedZoneId).toBeUndefined();
    expect(config.bucketName).toBeUndefined();
  });

  it("keeps the existing production account and region", () => {
    expect(envConfig[ENVIRONMENT.PRODUCTION].env).toEqual({
      account: "611411462849",
      region: "eu-west-2",
    });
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
      dnsMode: "manual",
      tlsMode: "auto",
      recordName: "test.example.com",
      backupRetentionDays: 30,
    });
  });

  it("accepts numeric and numeric-string backup retention overrides", () => {
    expect(loadConfig(reader({ backupRetentionDays: 7 })).backupRetentionDays).toBe(7);
    expect(loadConfig(reader({ backupRetentionDays: "14" })).backupRetentionDays).toBe(14);
    expect(loadConfig(reader({ backupRetentionDays: "1" })).backupRetentionDays).toBe(1);
    expect(loadConfig(reader({ backupRetentionDays: 3650 })).backupRetentionDays).toBe(3650);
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
      expect(() => loadConfig(reader({ backupRetentionDays }))).toThrow(/backupRetentionDays/);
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
    expect(config.dnsMode).toBe("route53");
    expect(config.hostedZoneId).toBe("Z1234567890ABC");
    expect(config.recordName).toBe("box.example.com");
  });

  it("defaults the record name to the configured hostname", () => {
    const config = loadConfig(reader({ hostname: "box.example.com" }));
    expect(config.recordName).toBe("box.example.com");
    expect(loadConfig(reader({ hostname: "box.example.com", recordName: "app.example.com" })).recordName).toBe(
      "app.example.com",
    );
  });

  it("rejects unknown DNS modes", () => {
    for (const dnsMode of ["cloudflare", "Route53", "automatic", "MANUAL"]) {
      expect(() => loadConfig(reader({ dnsMode }))).toThrow(/dnsMode/);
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
      expect(() => loadConfig(reader({ tlsMode }))).toThrow(/tlsMode/);
    }
    expect(() => loadConfig(reader({ tlsMode: 42 }))).toThrow(/tlsMode/);
    expect(() => loadConfig(reader({ tlsMode: true }))).toThrow(/tlsMode/);
  });

  it("requires a hosted zone id in Route 53 mode", () => {
    expect(() =>
      loadConfig(reader({ dnsMode: "route53", hostedZoneId: "" })),
    ).toThrow(/hostedZoneId.*required.*route53/);
    expect(() => loadConfig(reader({ dnsMode: "route53" }))).toThrow(/hostedZoneId/);
  });

  it("rejects malformed hosted zone ids in both DNS modes", () => {
    for (const hostedZoneId of ["Z", "1234567890ABC", "z1234567890abc", "Z123/abc", "/hostedzone/Z123", "Z123 abc"]) {
      expect(() => loadConfig(reader({ dnsMode: "route53", hostedZoneId }))).toThrow(
        /hostedZoneId/,
      );
      expect(() => loadConfig(reader({ dnsMode: "manual", hostedZoneId }))).toThrow(
        /hostedZoneId/,
      );
    }
    expect(() => loadConfig(reader({ hostedZoneId: 123 }))).toThrow(/hostedZoneId/);
  });

  it("rejects malformed record names", () => {
    for (const recordName of [
      "https://app.example.com",
      "app",
      "app.example.com.",
      "App.Example.com",
      "app_example.com",
      "app.example.com/path",
    ]) {
      expect(() => loadConfig(reader({ recordName }))).toThrow(/recordName/);
    }
    expect(() => loadConfig(reader({ recordName: 42 }))).toThrow(/recordName/);
  });

  it("accepts optional DNS settings in manual mode but validates them", () => {
    const config = loadConfig(
      reader({
        dnsMode: "manual",
        hostedZoneId: "Z1234567890ABC",
        recordName: "box.example.com",
      }),
    );
    expect(config.dnsMode).toBe("manual");
    expect(config.hostedZoneId).toBe("Z1234567890ABC");
    expect(config.recordName).toBe("box.example.com");
  });

  it("rejects a hostname with a scheme", () => {
    expect(() => loadConfig(reader({ hostname: "https://opencode.example.com" }))).toThrow(
      /hostname/,
    );
  });

  it("rejects an invalid instance name", () => {
    expect(() => loadConfig(reader({ instanceName: "Not_Valid" }))).toThrow(/instanceName/);
  });

  it("rejects malformed bundle and blueprint ids", () => {
    expect(() => loadConfig(reader({ bundleId: "medium" }))).toThrow(/bundleId/);
    expect(() => loadConfig(reader({ blueprintId: "ubuntu 24.04" }))).toThrow(/blueprintId/);
  });

  it("rejects a non-string context value", () => {
    expect(() => loadConfig(reader({ bundleId: 42 }))).toThrow(/bundleId/);
  });

  it("accepts prerelease OpenCode version overrides", () => {
    expect(loadConfig(reader({ opencodeVersion: "2.7.0-beta.1" })).opencodeVersion).toBe(
      "2.7.0-beta.1",
    );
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
      expect(() => loadConfig(reader({ opencodeVersion }))).toThrow(/opencodeVersion/);
    }
  });

  it("rejects a non-string OpenCode version override", () => {
    expect(() => loadConfig(reader({ opencodeVersion: 264 }))).toThrow(/opencodeVersion/);
  });

  it("rejects an availability zone outside the production region", () => {
    expect(() => loadConfig(reader({ availabilityZone: "us-east-1a" }))).toThrow(
      /availabilityZone/,
    );
  });

  it("accepts a valid bucket name override", () => {
    expect(loadConfig(reader({ bucketName: "my-opencode-bucket-01" })).bucketName).toBe(
      "my-opencode-bucket-01",
    );
  });

  it("rejects invalid bucket name overrides", () => {
    for (const bucketName of ["ab", "Uppercase-Bucket", "has_underscore", "-leading", "trailing-", "a".repeat(64)]) {
      expect(() => loadConfig(reader({ bucketName }))).toThrow(/bucketName/);
    }
  });

  it("rejects a non-string bucket name override", () => {
    expect(() => loadConfig(reader({ bucketName: 42 }))).toThrow(/bucketName/);
  });
});
