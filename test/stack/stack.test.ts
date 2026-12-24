import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../lib/config/load-config.ts";
import { OpenCodeLightsailStack } from "../../lib/stack/stack.ts";
import { decodeUserData, extractInstalledFile } from "../helpers.ts";

type JsonObject = Record<string, unknown>;

type Port = {
  AccessDirection: string;
  FromPort: number;
  ToPort: number;
  Cidrs: string[];
  Ipv6Cidrs: string[];
  Protocol: string;
};

const isJsonObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isUnknownArray = (value: unknown): value is unknown[] =>
  Array.isArray(value);

const expectJsonObject = (value: unknown, label: string): JsonObject => {
  if (!isJsonObject(value))
    throw new Error(`Expected ${label} to be an object`);
  return value;
};

const expectArray = (value: unknown, label: string): unknown[] => {
  if (!isUnknownArray(value))
    throw new Error(`Expected ${label} to be an array`);
  return value;
};

const expectString = (value: unknown, label: string): string => {
  if (typeof value !== "string")
    throw new Error(`Expected ${label} to be a string`);
  return value;
};

const expectNumber = (value: unknown, label: string): number => {
  if (typeof value !== "number")
    throw new Error(`Expected ${label} to be a number`);
  return value;
};

const expectStringArray = (value: unknown, label: string): string[] =>
  expectArray(value, label).map((item, index) =>
    expectString(item, `${label}[${index}]`),
  );

const expectPort = (value: unknown, label: string): Port => {
  const port = expectJsonObject(value, label);
  return {
    AccessDirection: expectString(
      port.AccessDirection,
      `${label}.AccessDirection`,
    ),
    FromPort: expectNumber(port.FromPort, `${label}.FromPort`),
    ToPort: expectNumber(port.ToPort, `${label}.ToPort`),
    Cidrs: expectStringArray(port.Cidrs, `${label}.Cidrs`),
    Ipv6Cidrs: expectStringArray(port.Ipv6Cidrs, `${label}.Ipv6Cidrs`),
    Protocol: expectString(port.Protocol, `${label}.Protocol`),
  };
};

const findNamedObjects = (
  raw: unknown,
  label: string,
): Record<string, JsonObject> => {
  const objects = expectJsonObject(raw, label);
  return Object.fromEntries(
    Object.entries(objects).map(([name, value]) => [
      name,
      expectJsonObject(value, `${label} ${name}`),
    ]),
  );
};

const findResources = (
  template: Template,
  type: string,
): Record<string, JsonObject> =>
  findNamedObjects(template.findResources(type), type);

const findOutputs = (template: Template): Record<string, JsonObject> =>
  findNamedObjects(template.findOutputs("*"), "outputs");

const firstResource = (template: Template, type: string): JsonObject => {
  const resource = Object.values(findResources(template, type)).at(0);
  if (!resource) throw new Error(`Expected a ${type} resource`);
  return resource;
};

const getInstanceUserData = (template: Template): unknown => {
  const instance = firstResource(template, "AWS::Lightsail::Instance");
  const properties = expectJsonObject(
    instance.Properties,
    "Lightsail instance Properties",
  );
  return properties.UserData;
};

const dependsOnResource = (
  resource: JsonObject,
  logicalId: string,
): boolean => {
  const dependsOn = resource.DependsOn;
  return isUnknownArray(dependsOn)
    ? dependsOn.includes(logicalId)
    : dependsOn === logicalId;
};

const TEST_ACCOUNT = "123456789012";

describe("OpenCodeLightsailStack", () => {
  let template: Template;

  beforeAll(() => {
    vi.stubEnv("CDK_DEFAULT_ACCOUNT", TEST_ACCOUNT);
    vi.stubEnv("CDK_DEFAULT_REGION", "eu-west-2");
    const app = new App();
    const stack = new OpenCodeLightsailStack(app, "Test", {
      config: loadConfig(() => undefined),
      env: { account: "123456789012", region: "eu-west-2" },
    });
    template = Template.fromStack(stack);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("creates one Lightsail instance with tags and daily snapshots", () => {
    template.resourceCountIs("AWS::Lightsail::Instance", 1);
    template.hasResourceProperties("AWS::Lightsail::Instance", {
      InstanceName: "opencode-lightsail",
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
        { Key: "project", Value: "opencode-lightsail" },
      ]),
    });
  });

  it("opens exactly inbound TCP 22, 80 and 443 to IPv4 and IPv6", () => {
    const instances = Object.values(
      findResources(template, "AWS::Lightsail::Instance"),
    );
    expect(instances).toHaveLength(1);
    const instanceProperties = expectJsonObject(
      instances[0].Properties,
      "Lightsail instance Properties",
    );
    const networking = expectJsonObject(
      instanceProperties.Networking,
      "Lightsail instance Networking",
    );
    const ports = expectArray(networking.Ports, "Lightsail instance Ports").map(
      (port, index) => expectPort(port, `Lightsail instance Ports[${index}]`),
    );
    expect(ports.map((p) => p.FromPort).sort((a, b) => a - b)).toEqual([
      22, 80, 443,
    ]);
    for (const port of ports) {
      expect(port.ToPort).toBe(port.FromPort);
      expect(port.Protocol).toBe("tcp");
      expect(port.AccessDirection).toBe("inbound");
      expect(port.Cidrs).toEqual(["0.0.0.0/0"]);
      expect(port.Ipv6Cidrs).toEqual(["::/0"]);
    }
  });

  it("creates one private, small, retained bucket accessible only to the instance", () => {
    template.resourceCountIs("AWS::Lightsail::Bucket", 1);
    const bucket = firstResource(template, "AWS::Lightsail::Bucket");
    expect(bucket.DeletionPolicy).toBe("Retain");
    expect(bucket.UpdateReplacePolicy).toBe("Retain");
    const properties = expectJsonObject(bucket.Properties, "bucket Properties");
    expect(properties).toMatchObject({
      BucketName: "opencode-lightsail-123456789012",
      BundleId: "small_1_0",
      ObjectVersioning: false,
      AccessRules: { GetObject: "private", AllowPublicOverrides: false },
      ResourcesReceivingAccess: ["opencode-lightsail"],
    });
    const tags = expectArray(properties.Tags, "bucket Tags");
    expect(tags).toHaveLength(2);
    expect(properties.Tags).toEqual(
      expect.arrayContaining([
        { Key: "project", Value: "opencode-lightsail" },
        { Key: "managed-by", Value: "cdk" },
      ]),
    );
    const instanceLogicalId = Object.keys(
      findResources(template, "AWS::Lightsail::Instance"),
    )[0];
    expect(dependsOnResource(bucket, instanceLogicalId)).toBe(true);
    template.hasOutput("BucketName", {
      Value: "opencode-lightsail-123456789012",
    });
  });

  it("creates no Lambda functions, IAM roles, or custom resources", () => {
    const resources = findNamedObjects(
      template.findResources("*"),
      "resources",
    );
    const resourceTypes = Object.values(resources).map((resource) =>
      expectString(resource.Type, "resource Type"),
    );
    expect(resourceTypes).not.toContain("AWS::Lambda::Function");
    expect(resourceTypes).not.toContain("AWS::IAM::Role");
    expect(resourceTypes).not.toContain("AWS::CloudFormation::CustomResource");
    expect(resourceTypes.filter((type) => type.startsWith("Custom::"))).toEqual(
      [],
    );
    template.resourceCountIs("AWS::Lambda::Function", 0);
    template.resourceCountIs("AWS::IAM::Role", 0);
  });

  it("creates one static IP attached to and dependent on the instance", () => {
    template.resourceCountIs("AWS::Lightsail::StaticIp", 1);
    const instanceLogicalId = Object.keys(
      findResources(template, "AWS::Lightsail::Instance"),
    )[0];
    const staticIp = firstResource(template, "AWS::Lightsail::StaticIp");
    expect(staticIp.Properties).toEqual({
      AttachedTo: "opencode-lightsail",
      StaticIpName: "opencode-lightsail-ip",
    });
    expect(dependsOnResource(staticIp, instanceLogicalId)).toBe(true);
  });

  it("passes the hostname, bucket name, and region into user data without secrets", () => {
    const rawUserData = expectString(
      getInstanceUserData(template),
      "Lightsail instance UserData",
    );
    expect(Buffer.byteLength(rawUserData, "utf8")).toBeLessThanOrEqual(
      16 * 1024,
    );
    expect(rawUserData).toMatch(
      /^#!\/bin\/sh\nset -eu\necho '([A-Za-z0-9+/=]+)' \| base64 -d \| gzip -dc > \/usr\/local\/sbin\/opencode-user-data\.sh\nchmod 0700 \/usr\/local\/sbin\/opencode-user-data\.sh\nexec \/bin\/sh \/usr\/local\/sbin\/opencode-user-data\.sh\n$/,
    );
    const userData = decodeUserData(rawUserData);
    expect(userData).toContain("host=opencode.example.com");
    expect(userData).toContain('BUCKET="opencode-lightsail-123456789012"');
    expect(userData).toContain('REGION="eu-west-2"');
    expect(userData).toContain('--version "2.6.4"');
    expect(userData).toContain("/opt/opencode/bin/fetch-secrets.sh");
    expect(userData).toContain("/opt/opencode/bin/update.sh");
    expect(userData).toContain("/opt/opencode/bin/backup-sync.sh");
    expect(userData).toContain("/etc/cron.d/opencode-backup");
    expect(userData).toContain('RETENTION_DAYS="${RETENTION_DAYS:-30}"');
    expect(userData).toContain(
      "30 4 * * * root /opt/opencode/bin/backup-sync.sh",
    );
    expect(userData).toContain("/etc/systemd/system/opencode-secrets.service");
    expect(userData).toContain("/etc/systemd/system/opencode.service");
    expect(userData).toContain("opencode serve --service");
    expect(userData).toContain("EnvironmentFile=/opt/opencode/secrets.env");
    expect(userData).toMatch(
      /^#!\/bin\/sh\ncat > \/usr\/local\/sbin\/opencode-bootstrap\.sh/,
    );
    expect(userData.match(/__[A-Z_]+__/g) ?? []).toEqual([]);
    expect(userData).not.toMatch(/OPENCODE_PASSWORD=[0-9a-f]{16,}/);
    expect(userData).not.toContain("AWS_SECRET_ACCESS_KEY");
  });

  it("creates no Route 53 resources in manual DNS mode", () => {
    template.resourceCountIs("AWS::Route53::RecordSet", 0);
    template.resourceCountIs("AWS::Route53::HostedZone", 0);
  });

  it("ignores Route 53 settings in manual DNS mode", () => {
    const app = new App();
    const stack = new OpenCodeLightsailStack(app, "ManualWithDnsSettings", {
      config: loadConfig(
        (key) =>
          ({
            dnsMode: "manual",
            hostedZoneId: "Z1234567890ABC",
            recordName: "box.example.com",
          })[key],
      ),
      env: { account: "123456789012", region: "eu-west-2" },
    });
    const manual = Template.fromStack(stack);
    manual.resourceCountIs("AWS::Lightsail::StaticIp", 1);
    manual.resourceCountIs("AWS::Route53::RecordSet", 0);
    manual.resourceCountIs("AWS::Route53::HostedZone", 0);
    manual.hasOutput("Hostname", { Value: "opencode.example.com" });
  });

  it("creates a Route 53 A record pointing at the static IP in route53 mode", () => {
    const app = new App();
    const stack = new OpenCodeLightsailStack(app, "Route53", {
      config: loadConfig(
        (key) =>
          ({
            dnsMode: "route53",
            hostedZoneId: "Z1234567890ABC",
          })[key],
      ),
      env: { account: "123456789012", region: "eu-west-2" },
    });
    const route53 = Template.fromStack(stack);
    route53.resourceCountIs("AWS::Route53::HostedZone", 0);
    route53.resourceCountIs("AWS::Route53::RecordSet", 1);
    route53.hasResourceProperties("AWS::Route53::RecordSet", {
      HostedZoneId: "Z1234567890ABC",
      Name: "opencode.example.com.",
      Type: "A",
      TTL: "300",
      ResourceRecords: [
        { "Fn::GetAtt": [Match.stringLikeRegexp("StaticIp"), "IpAddress"] },
      ],
    });
    const record = firstResource(route53, "AWS::Route53::RecordSet");
    const recordLogicalId = Object.keys(
      findResources(route53, "AWS::Route53::RecordSet"),
    )[0];
    expect(record).toBeDefined();
    expect(recordLogicalId).toContain("DnsRecord");
    const staticIpLogicalId = Object.keys(
      findResources(route53, "AWS::Lightsail::StaticIp"),
    )[0];
    expect(dependsOnResource(record, staticIpLogicalId)).toBe(true);
    route53.hasOutput("PublicIp", {
      Value: { "Fn::GetAtt": [staticIpLogicalId, "IpAddress"] },
    });
    route53.hasOutput("OpenCodeUrl", { Value: "https://opencode.example.com" });
  });

  it("uses a custom Route 53 record name without duplicating the zone suffix", () => {
    const app = new App();
    const stack = new OpenCodeLightsailStack(app, "Route53CustomName", {
      config: loadConfig(
        (key) =>
          ({
            hostname: "opencode.example.com",
            dnsMode: "route53",
            hostedZoneId: "Z1234567890ABC",
            recordName: "app.example.com",
          })[key],
      ),
      env: { account: "123456789012", region: "eu-west-2" },
    });
    const route53 = Template.fromStack(stack);
    route53.hasResourceProperties("AWS::Route53::RecordSet", {
      HostedZoneId: "Z1234567890ABC",
      Name: "app.example.com.",
      Type: "A",
    });
  });

  it("exposes the six documented outputs", () => {
    const outputs = findOutputs(template);
    expect(Object.keys(outputs).sort()).toEqual(
      [
        "BucketName",
        "Hostname",
        "InstanceName",
        "OpenCodeUrl",
        "PublicIp",
        "SshCommand",
      ].sort(),
    );
    template.hasOutput("BucketName", {
      Value: "opencode-lightsail-123456789012",
    });
    template.hasOutput("Hostname", { Value: "opencode.example.com" });
    template.hasOutput("InstanceName", { Value: "opencode-lightsail" });
    template.hasOutput("OpenCodeUrl", {
      Value: "https://opencode.example.com",
    });
    expect(JSON.stringify(outputs.PublicIp)).toContain("IpAddress");
    expect(outputs.SshCommand.Value).toEqual({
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
    const stack = new OpenCodeLightsailStack(app, "Override", {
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
      env: { account: "123456789012", region: "eu-west-2" },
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
    custom.resourceCountIs("AWS::Lightsail::Bucket", 1);
    custom.hasResourceProperties("AWS::Lightsail::Bucket", {
      BucketName: "opencode-lightsail-123456789012",
      ResourcesReceivingAccess: ["custom-box"],
    });
    custom.hasOutput("BucketName", {
      Value: "opencode-lightsail-123456789012",
    });
    custom.hasOutput("OpenCodeUrl", { Value: "https://box.example.com" });
    const customUserData = decodeUserData(getInstanceUserData(custom));
    expect(customUserData).toContain('--version "2.7.0"');
    expect(customUserData).not.toContain('--version "2.6.4"');
  });

  it("uses a configured bucket name override", () => {
    const app = new App();
    const stack = new OpenCodeLightsailStack(app, "BucketOverride", {
      config: loadConfig((key) => ({ bucketName: "custom-bucket-123" })[key]),
      env: { account: "123456789012", region: "eu-west-2" },
    });
    const custom = Template.fromStack(stack);
    custom.resourceCountIs("AWS::Lightsail::Bucket", 1);
    custom.hasResourceProperties("AWS::Lightsail::Bucket", {
      BucketName: "custom-bucket-123",
      ResourcesReceivingAccess: ["opencode-lightsail"],
    });
    custom.hasOutput("BucketName", { Value: "custom-bucket-123" });
    expect(decodeUserData(getInstanceUserData(custom))).toContain(
      'BUCKET="custom-bucket-123"',
    );
  });

  it("passes backup retention overrides into user data", () => {
    const app = new App();
    const stack = new OpenCodeLightsailStack(app, "RetentionOverride", {
      config: loadConfig((key) => ({ backupRetentionDays: "7" })[key]),
      env: { account: "123456789012", region: "eu-west-2" },
    });
    const custom = Template.fromStack(stack);
    const userData = decodeUserData(getInstanceUserData(custom));
    expect(userData).toContain('RETENTION_DAYS="${RETENTION_DAYS:-7}"');
    expect(userData).not.toContain("__BACKUP_RETENTION_DAYS__");
  });

  it("renders the http TLS mode Caddyfile and OpenCodeUrl from the static IP", () => {
    const app = new App();
    const stack = new OpenCodeLightsailStack(app, "HttpTlsMode", {
      config: loadConfig((key) => ({ tlsMode: "http" })[key]),
      env: { account: "123456789012", region: "eu-west-2" },
    });
    const httpMode = Template.fromStack(stack);
    const userData = decodeUserData(getInstanceUserData(httpMode));
    const caddyfile = extractInstalledFile(userData, "/etc/caddy/Caddyfile");
    expect(caddyfile).toContain(":80 {");
    expect(caddyfile).toContain("reverse_proxy 127.0.0.1:49374 {");
    expect(caddyfile).toContain("flush_interval -1");
    expect(caddyfile).not.toContain("opencode.example.com");
    expect(caddyfile).not.toContain("__HOSTNAME__");
    httpMode.hasOutput("OpenCodeUrl", {
      Value: {
        "Fn::Join": [
          "",
          [
            "http://",
            { "Fn::GetAtt": [Match.stringLikeRegexp("StaticIp"), "IpAddress"] },
          ],
        ],
      },
    });
  });

  it("keeps the bucket name and access independent of a long instance name", () => {
    const longInstanceName = "a".repeat(60);
    const app = new App();
    const stack = new OpenCodeLightsailStack(app, "LongName", {
      config: loadConfig((key) => ({ instanceName: longInstanceName })[key]),
      env: { account: "123456789012", region: "eu-west-2" },
    });
    const longName = Template.fromStack(stack);
    longName.resourceCountIs("AWS::Lightsail::Bucket", 1);
    longName.hasResourceProperties("AWS::Lightsail::Bucket", {
      BucketName: "opencode-lightsail-123456789012",
      ResourcesReceivingAccess: [longInstanceName],
    });
    longName.hasOutput("BucketName", {
      Value: "opencode-lightsail-123456789012",
    });
  });
});
