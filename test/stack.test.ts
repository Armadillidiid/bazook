import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../lib/config.ts";
import { BazookLightsailStack } from "../lib/stack.ts";

const decodeUserData = (raw: unknown): string => {
  expect(typeof raw).toBe("string");
  const userData = raw as string;
  const match = userData.match(
    /^#!\/bin\/sh\nset -eu\necho '([A-Za-z0-9+/=]+)' \| base64 -d \| gzip -dc > \/usr\/local\/sbin\/opencode-user-data\.sh\nchmod 0700 \/usr\/local\/sbin\/opencode-user-data\.sh\nexec \/bin\/sh \/usr\/local\/sbin\/opencode-user-data\.sh\n$/,
  );
  if (!match) return userData;
  return gunzipSync(Buffer.from(match[1]!, "base64")).toString("utf8");
};

describe("BazookLightsailStack", () => {
  let template: Template;

  beforeAll(() => {
    const app = new App();
    const stack = new BazookLightsailStack(app, "Test", {
      config: loadConfig(() => undefined),
      env: { account: "611411462849", region: "eu-west-2" },
    });
    template = Template.fromStack(stack);
  });

  it("creates one Lightsail instance with tags and daily snapshots", () => {
    template.resourceCountIs("AWS::Lightsail::Instance", 1);
    template.hasResourceProperties("AWS::Lightsail::Instance", {
      InstanceName: "bazook",
      BlueprintId: "ubuntu_24_04",
      BundleId: "medium_3_0",
      AvailabilityZone: "eu-west-2a",
      AddOns: [
        {
          AddOnType: "AutoSnapshot",
          AutoSnapshotAddOnRequest: { SnapshotTimeOfDay: "03:00" },
        },
      ],
      Tags: Match.arrayWith([
        { Key: "managed-by", Value: "cdk" },
        { Key: "project", Value: "bazook" },
      ]),
    });
  });

  it("opens exactly inbound TCP 22, 80 and 443 to IPv4 and IPv6", () => {
    const instances = Object.values(template.findResources("AWS::Lightsail::Instance"));
    expect(instances).toHaveLength(1);
    const ports = instances[0]?.Properties.Networking.Ports as Array<{
      AccessDirection: string;
      FromPort: number;
      ToPort: number;
      Cidrs: string[];
      Ipv6Cidrs: string[];
      Protocol: string;
    }>;
    expect(ports.map((p) => p.FromPort).sort((a, b) => a - b)).toEqual([22, 80, 443]);
    for (const port of ports) {
      expect(port.ToPort).toBe(port.FromPort);
      expect(port.Protocol).toBe("tcp");
      expect(port.AccessDirection).toBe("inbound");
      expect(port.Cidrs).toEqual(["0.0.0.0/0"]);
      expect(port.Ipv6Cidrs).toEqual(["::/0"]);
    }
  });

  it("creates a private, small, retained bucket accessible only to the instance", () => {
    template.resourceCountIs("AWS::Lightsail::Bucket", 1);
    const buckets = template.findResources("AWS::Lightsail::Bucket");
    const bucket = Object.values(buckets)[0];
    expect(bucket?.DeletionPolicy).toBe("Retain");
    expect(bucket?.Properties).toMatchObject({
      BucketName: "bazook-611411462849",
      BundleId: "small_1_0",
      ObjectVersioning: false,
      AccessRules: { GetObject: "private", AllowPublicOverrides: false },
      ResourcesReceivingAccess: ["bazook"],
    });
    expect(bucket?.Properties.ReadOnlyAccessAccounts).toBeUndefined();
    expect(bucket?.Properties.Tags).toEqual(
      expect.arrayContaining([
        { Key: "project", Value: "bazook" },
        { Key: "managed-by", Value: "cdk" },
      ]),
    );

    const instanceLogicalId = Object.keys(template.findResources("AWS::Lightsail::Instance"))[0];
    const dependsOn = bucket?.DependsOn;
    expect(
      Array.isArray(dependsOn)
        ? dependsOn.includes(instanceLogicalId)
        : dependsOn === instanceLogicalId,
    ).toBe(true);
  });

  it("creates one static IP attached to and dependent on the instance", () => {
    template.resourceCountIs("AWS::Lightsail::StaticIp", 1);
    const instances = template.findResources("AWS::Lightsail::Instance");
    const staticIps = template.findResources("AWS::Lightsail::StaticIp");
    const instanceLogicalId = Object.keys(instances)[0];
    const staticIp = Object.values(staticIps)[0];
    expect(staticIp?.Properties).toEqual({
      AttachedTo: "bazook",
      StaticIpName: "bazook-ip",
    });
    const dependsOn = staticIp?.DependsOn;
    expect(
      Array.isArray(dependsOn)
        ? dependsOn.includes(instanceLogicalId)
        : dependsOn === instanceLogicalId,
    ).toBe(true);
  });

  it("passes the hostname, bucket name, and region into user data without secrets", () => {
    const instances = template.findResources("AWS::Lightsail::Instance");
    const rawUserData = Object.values(instances)[0]?.Properties.UserData;
    expect(Buffer.byteLength(rawUserData as string, "utf8")).toBeLessThanOrEqual(16 * 1024);
    expect(rawUserData).toMatch(
      /^#!\/bin\/sh\nset -eu\necho '[A-Za-z0-9+/=]+' \| base64 -d \| gzip -dc > \/usr\/local\/sbin\/opencode-user-data\.sh\nchmod 0700 \/usr\/local\/sbin\/opencode-user-data\.sh\nexec \/bin\/sh \/usr\/local\/sbin\/opencode-user-data\.sh\n$/,
    );
    const userData = decodeUserData(rawUserData);
    expect(userData).toContain("host=opencode.akronrealty.co");
    expect(userData).toContain('BUCKET="bazook-611411462849"');
    expect(userData).toContain('REGION="eu-west-2"');
    expect(userData).toContain('--version "2.6.4"');
    expect(userData).toContain("/opt/opencode/bin/fetch-secrets.sh");
    expect(userData).toContain("/opt/opencode/bin/update.sh");
    expect(userData).toContain("/opt/opencode/bin/backup-sync.sh");
    expect(userData).toContain("/etc/cron.d/opencode-backup");
    expect(userData).toContain('RETENTION_DAYS="${RETENTION_DAYS:-30}"');
    expect(userData).toContain("30 4 * * * root /opt/opencode/bin/backup-sync.sh");
    expect(userData).toContain("/etc/systemd/system/opencode-secrets.service");
    expect(userData).toContain("/etc/systemd/system/opencode.service");
    expect(userData).toContain("opencode serve --service");
    expect(userData).toContain("EnvironmentFile=/opt/opencode/secrets.env");
    expect(userData).toMatch(/^#!\/bin\/sh\ncat > \/usr\/local\/sbin\/opencode-bootstrap\.sh/);
    expect(userData?.match(/__[A-Z_]+__/g) ?? []).toEqual([]);
    expect(userData).not.toMatch(/OPENCODE_PASSWORD=[0-9a-f]{16,}/);
    expect(userData).not.toContain("AWS_SECRET_ACCESS_KEY");
  });

  it("creates no Route 53 resources in manual DNS mode", () => {
    template.resourceCountIs("AWS::Route53::RecordSet", 0);
    template.resourceCountIs("AWS::Route53::HostedZone", 0);
  });

  it("ignores Route 53 settings in manual DNS mode", () => {
    const app = new App();
    const stack = new BazookLightsailStack(app, "ManualWithDnsSettings", {
      config: loadConfig(
        (key) =>
          ({
            dnsMode: "manual",
            hostedZoneId: "Z1234567890ABC",
            recordName: "box.example.com",
          })[key],
      ),
      env: { account: "611411462849", region: "eu-west-2" },
    });
    const manual = Template.fromStack(stack);
    manual.resourceCountIs("AWS::Lightsail::StaticIp", 1);
    manual.resourceCountIs("AWS::Route53::RecordSet", 0);
    manual.resourceCountIs("AWS::Route53::HostedZone", 0);
    manual.hasOutput("Hostname", { Value: "opencode.akronrealty.co" });
  });

  it("creates a Route 53 A record pointing at the static IP in route53 mode", () => {
    const app = new App();
    const stack = new BazookLightsailStack(app, "Route53", {
      config: loadConfig(
        (key) =>
          ({
            dnsMode: "route53",
            hostedZoneId: "Z1234567890ABC",
          })[key],
      ),
      env: { account: "611411462849", region: "eu-west-2" },
    });
    const route53 = Template.fromStack(stack);
    route53.resourceCountIs("AWS::Route53::HostedZone", 0);
    route53.resourceCountIs("AWS::Route53::RecordSet", 1);
    route53.hasResourceProperties("AWS::Route53::RecordSet", {
      HostedZoneId: "Z1234567890ABC",
      Name: "opencode.akronrealty.co.",
      Type: "A",
      TTL: "300",
      ResourceRecords: [{ "Fn::GetAtt": [Match.stringLikeRegexp("StaticIp"), "IpAddress"] }],
    });
    const record = Object.values(route53.findResources("AWS::Route53::RecordSet"))[0];
    const recordLogicalId = Object.keys(route53.findResources("AWS::Route53::RecordSet"))[0];
    expect(record).toBeDefined();
    expect(recordLogicalId).toContain("DnsRecord");
    const dependsOn = record?.DependsOn;
    const staticIpLogicalId = Object.keys(route53.findResources("AWS::Lightsail::StaticIp"))[0];
    expect(
      Array.isArray(dependsOn)
        ? dependsOn.includes(staticIpLogicalId)
        : dependsOn === staticIpLogicalId,
    ).toBe(true);
    route53.hasOutput("PublicIp", {
      Value: { "Fn::GetAtt": [staticIpLogicalId, "IpAddress"] },
    });
    route53.hasOutput("OpenCodeUrl", { Value: "https://opencode.akronrealty.co" });
  });

  it("uses a custom Route 53 record name without duplicating the zone suffix", () => {
    const app = new App();
    const stack = new BazookLightsailStack(app, "Route53CustomName", {
      config: loadConfig(
        (key) =>
          ({
            hostname: "opencode.akronrealty.co",
            dnsMode: "route53",
            hostedZoneId: "Z1234567890ABC",
            recordName: "app.example.com",
          })[key],
      ),
      env: { account: "611411462849", region: "eu-west-2" },
    });
    const route53 = Template.fromStack(stack);
    route53.hasResourceProperties("AWS::Route53::RecordSet", {
      HostedZoneId: "Z1234567890ABC",
      Name: "app.example.com.",
      Type: "A",
    });
  });

  it("exposes the six documented outputs", () => {
    const outputs = template.findOutputs("*");
    expect(Object.keys(outputs).sort()).toEqual(
      ["BucketName", "Hostname", "InstanceName", "OpenCodeUrl", "PublicIp", "SshCommand"].sort(),
    );
    template.hasOutput("BucketName", { Value: "bazook-611411462849" });
    template.hasOutput("Hostname", { Value: "opencode.akronrealty.co" });
    template.hasOutput("InstanceName", { Value: "bazook" });
    template.hasOutput("OpenCodeUrl", {
      Value: "https://opencode.akronrealty.co",
    });
    expect(JSON.stringify(outputs.PublicIp)).toContain("IpAddress");
    expect(outputs.SshCommand?.Value).toEqual({
      "Fn::Join": [
        "",
        [
          "ssh -i ~/.ssh/LightsailDefaultKey-eu-west-2.pem ubuntu@",
          { "Fn::GetAtt": ["StaticIp", "IpAddress"] },
        ],
      ],
    });
  });

  it("synthesizes context overrides", () => {
    const app = new App();
    const stack = new BazookLightsailStack(app, "Override", {
      config: loadConfig(
        (key) =>
          ({
            bundleId: "large_3_0",
            blueprintId: "ubuntu_22_04",
            instanceName: "custom-box",
            hostname: "box.example.com",
            availabilityZone: "eu-west-2b",
            opencodeVersion: "2.7.0",
          })[key],
      ),
      env: { account: "611411462849", region: "eu-west-2" },
    });
    const custom = Template.fromStack(stack);
    custom.hasResourceProperties("AWS::Lightsail::Instance", {
      InstanceName: "custom-box",
      BundleId: "large_3_0",
      BlueprintId: "ubuntu_22_04",
      AvailabilityZone: "eu-west-2b",
    });
    custom.hasResourceProperties("AWS::Lightsail::StaticIp", {
      AttachedTo: "custom-box",
      StaticIpName: "custom-box-ip",
    });
    custom.hasResourceProperties("AWS::Lightsail::Bucket", {
      BucketName: "custom-box-611411462849",
      ResourcesReceivingAccess: ["custom-box"],
    });
    custom.hasOutput("BucketName", { Value: "custom-box-611411462849" });
    custom.hasOutput("OpenCodeUrl", { Value: "https://box.example.com" });
    const customUserData = decodeUserData(
      Object.values(custom.findResources("AWS::Lightsail::Instance"))[0]?.Properties.UserData,
    );
    expect(customUserData).toContain('--version "2.7.0"');
    expect(customUserData).not.toContain('--version "2.6.4"');
  });

  it("uses a configured bucket name override", () => {
    const app = new App();
    const stack = new BazookLightsailStack(app, "BucketOverride", {
      config: loadConfig((key) => ({ bucketName: "custom-bucket-123" })[key]),
      env: { account: "611411462849", region: "eu-west-2" },
    });
    const custom = Template.fromStack(stack);
    custom.hasResourceProperties("AWS::Lightsail::Bucket", {
      BucketName: "custom-bucket-123",
      ResourcesReceivingAccess: ["bazook"],
    });
    custom.hasOutput("BucketName", { Value: "custom-bucket-123" });
    const instances = custom.findResources("AWS::Lightsail::Instance");
    expect(
      decodeUserData(Object.values(instances)[0]?.Properties.UserData),
    ).toContain('BUCKET="custom-bucket-123"');
  });

  it("passes backup retention overrides into user data", () => {
    const app = new App();
    const stack = new BazookLightsailStack(app, "RetentionOverride", {
      config: loadConfig((key) => ({ backupRetentionDays: "7" })[key]),
      env: { account: "611411462849", region: "eu-west-2" },
    });
    const custom = Template.fromStack(stack);
    const userData = decodeUserData(
      Object.values(custom.findResources("AWS::Lightsail::Instance"))[0]?.Properties.UserData,
    );
    expect(userData).toContain('RETENTION_DAYS="${RETENTION_DAYS:-7}"');
    expect(userData).not.toContain("__BACKUP_RETENTION_DAYS__");
  });

  it("renders the http TLS mode Caddyfile and OpenCodeUrl from the static IP", () => {
    const app = new App();
    const stack = new BazookLightsailStack(app, "HttpTlsMode", {
      config: loadConfig((key) => ({ tlsMode: "http" })[key]),
      env: { account: "611411462849", region: "eu-west-2" },
    });
    const httpMode = Template.fromStack(stack);
    const userData = decodeUserData(
      Object.values(httpMode.findResources("AWS::Lightsail::Instance"))[0]?.Properties.UserData,
    );
    const start = userData.indexOf("cat > /etc/caddy/Caddyfile <<'OPENCODE_FILE_EOF'\n");
    expect(start).toBeGreaterThanOrEqual(0);
    const bodyStart = start + "cat > /etc/caddy/Caddyfile <<'OPENCODE_FILE_EOF'\n".length;
    const end = userData.indexOf("\nOPENCODE_FILE_EOF\n", bodyStart);
    expect(end).toBeGreaterThan(bodyStart);
    const caddyfile = userData.slice(bodyStart, end);
    expect(caddyfile).toContain(":80 {");
    expect(caddyfile).toContain("reverse_proxy 127.0.0.1:49374 {");
    expect(caddyfile).toContain("flush_interval -1");
    expect(caddyfile).not.toContain("opencode.akronrealty.co");
    expect(caddyfile).not.toContain("__HOSTNAME__");
    httpMode.hasOutput("OpenCodeUrl", {
      Value: {
        "Fn::Join": [
          "",
          ["http://", { "Fn::GetAtt": [Match.stringLikeRegexp("StaticIp"), "IpAddress"] }],
        ],
      },
    });
  });

  it("rejects a derived bucket name that is not valid for Lightsail", () => {
    const app = new App();
    expect(
      () =>
        new BazookLightsailStack(app, "LongName", {
          config: loadConfig((key) => ({ instanceName: "a".repeat(60) })[key]),
          env: { account: "611411462849", region: "eu-west-2" },
        }),
    ).toThrow(/bucketName/);
  });
});
