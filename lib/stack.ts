import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import { CfnBucket, CfnInstance, CfnStaticIp } from "aws-cdk-lib/aws-lightsail";
import { ARecord, HostedZone, RecordTarget } from "aws-cdk-lib/aws-route53";
import type { Construct } from "constructs";
import { BUCKET_NAME_PATTERN, REGION, type StackConfig } from "./config.ts";
import { PROJECT } from "./constant.ts";
import { compressUserData, renderUserData } from "./user-data.ts";

export interface BazookLightsailStackProps extends StackProps {
  config: StackConfig;
}

const PUBLIC_PORTS = [22, 80, 443];
const SNAPSHOT_TIME_OF_DAY = "03:00";
const BUCKET_BUNDLE_ID = "small_1_0";

export class BazookLightsailStack extends Stack {
  constructor(scope: Construct, id: string, props: BazookLightsailStackProps) {
    super(scope, id, props);
    const { config } = props;
    const bucketName = config.bucketName ?? `${config.instanceName}-${this.account}`;
    if (!BUCKET_NAME_PATTERN.test(bucketName)) {
      throw new Error(
        `Resolved bucketName "${bucketName}" must be 3-63 lowercase letters, digits, or hyphens, start and end with a letter or digit; configure bucketName or shorten instanceName`,
      );
    }
    const tags = [
      { key: "project", value: PROJECT },
      { key: "managed-by", value: "cdk" },
    ];

    const instance = new CfnInstance(this, "Instance", {
      instanceName: config.instanceName,
      blueprintId: config.blueprintId,
      bundleId: config.bundleId,
      availabilityZone: config.availabilityZone,
      userData: compressUserData(
        renderUserData({
          hostname: config.hostname,
          bucketName,
          region: REGION,
          opencodeVersion: config.opencodeVersion,
          backupRetentionDays: config.backupRetentionDays,
          tlsMode: config.tlsMode,
        }),
      ),
      addOns: [
        {
          addOnType: "AutoSnapshot",
          autoSnapshotAddOnRequest: {
            snapshotTimeOfDay: SNAPSHOT_TIME_OF_DAY,
          },
        },
      ],
      networking: {
        ports: PUBLIC_PORTS.map((port) => ({
          accessDirection: "inbound",
          fromPort: port,
          toPort: port,
          protocol: "tcp",
          cidrs: ["0.0.0.0/0"],
          ipv6Cidrs: ["::/0"],
        })),
      },
      tags,
    });

    const staticIp = new CfnStaticIp(this, "StaticIp", {
      staticIpName: `${config.instanceName}-ip`,
      attachedTo: instance.instanceName,
    });
    staticIp.node.addDependency(instance);

    const bucket = new CfnBucket(this, "Bucket", {
      bucketName,
      bundleId: BUCKET_BUNDLE_ID,
      objectVersioning: false,
      accessRules: { objectAccess: "private", allowPublicOverrides: false },
      resourcesReceivingAccess: [instance.instanceName],
      tags,
    });
    bucket.node.addDependency(instance);
    bucket.applyRemovalPolicy(RemovalPolicy.RETAIN);

    if (config.dnsMode === "route53") {
      if (config.hostedZoneId === undefined) {
        throw new Error(`Context "hostedZoneId" is required when dnsMode is "route53"`);
      }
      const zone = HostedZone.fromHostedZoneId(this, "HostedZone", config.hostedZoneId);
      const record = new ARecord(this, "DnsRecord", {
        zone,
        recordName: `${config.recordName}.`,
        target: RecordTarget.fromIpAddresses(staticIp.attrIpAddress),
        ttl: Duration.minutes(5),
      });
      record.node.addDependency(staticIp);
    }

    new CfnOutput(this, "PublicIp", { value: staticIp.attrIpAddress });
    new CfnOutput(this, "BucketName", { value: bucketName });
    new CfnOutput(this, "Hostname", { value: config.hostname });
    new CfnOutput(this, "InstanceName", { value: config.instanceName });
    new CfnOutput(this, "OpenCodeUrl", {
      value:
        config.tlsMode === "http"
          ? `http://${staticIp.attrIpAddress}`
          : `https://${config.hostname}`,
    });
    new CfnOutput(this, "SshCommand", {
      value: `ssh -i ~/.ssh/LightsailDefaultKey-${REGION}.pem ubuntu@${staticIp.attrIpAddress}`,
    });
  }
}
