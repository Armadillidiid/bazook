import { Stack } from "aws-cdk-lib";
import type { Construct } from "constructs";
import { createDnsRecord } from "./dns.ts";
import { createInstanceResources } from "./instance.ts";
import { createOutputs } from "./outputs.ts";
import type { BazookLightsailStackProps } from "./types.ts";

export type { BazookLightsailStackProps } from "./types.ts";

/**
 * Composes one disposable Lightsail deployment: instance and static IP,
 * optional Route 53 A record (route53 mode only), and the six stack outputs.
 * The durable private Lightsail bucket is provisioned outside this stack, so
 * destroying and redeploying the stack leaves secrets and backups intact. No
 * secret values are embedded in the template; first-boot user data fetches or
 * generates them in the bucket after the operator grants instance access.
 */
export class BazookLightsailStack extends Stack {
  constructor(scope: Construct, id: string, props: BazookLightsailStackProps) {
    super(scope, id, props);
    const { config } = props;

    const { instance, staticIp } = createInstanceResources(this, config);

    if (config.dns.mode === "route53") {
      createDnsRecord(this, config.dns, config.recordName, staticIp);
    }

    createOutputs(this, config, { instance, staticIp });
  }
}
