import { Duration } from "aws-cdk-lib";
import type { CfnStaticIp } from "aws-cdk-lib/aws-lightsail";
import { ARecord, HostedZone, RecordTarget } from "aws-cdk-lib/aws-route53";
import type { Construct } from "constructs";
import type { DnsRoute53 } from "../config/schema.ts";
import { DNS_RECORD_TTL_MINUTES } from "./constants.ts";

/**
 * Creates only an A record in an existing hosted zone (the zone is not managed).
 * recordName is passed with a trailing dot so CDK treats it as a bare FQDN
 * without appending the zone suffix; TTL is DNS_RECORD_TTL_MINUTES and the
 * record targets and depends on the static IP.
 */
export const createDnsRecord = (
  scope: Construct,
  dns: DnsRoute53,
  recordName: string,
  staticIp: CfnStaticIp,
): ARecord => {
  const zone = HostedZone.fromHostedZoneId(scope, "HostedZone", dns.hostedZoneId);
  const record = new ARecord(scope, "DnsRecord", {
    zone,
    recordName: `${recordName}.`,
    target: RecordTarget.fromIpAddresses(staticIp.attrIpAddress),
    ttl: Duration.minutes(DNS_RECORD_TTL_MINUTES),
  });
  record.node.addDependency(staticIp);
  return record;
};
