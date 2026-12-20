import { Stack } from "aws-cdk-lib";
import type { Construct } from "constructs";
import { createPrivateBucket } from "./bucket.ts";
import { createDnsRecord } from "./dns.ts";
import { createInstanceResources } from "./instance.ts";
import { createOutputs } from "./outputs.ts";
import type { BazookLightsailStackProps } from "./types.ts";

export type { BazookLightsailStackProps } from "./types.ts";

/**
 * Composes one stateless Lightsail deployment: instance and static IP, private
 * retained bucket with instance access, optional Route 53 A record (route53 mode
 * only), and the six stack outputs. No secret values are embedded in the
 * template; first-boot user data fetches or generates them in the bucket.
 */
export class BazookLightsailStack extends Stack {
  constructor(scope: Construct, id: string, props: BazookLightsailStackProps) {
    super(scope, id, props);
    const { config } = props;

    const { instance, staticIp } = createInstanceResources(this, config);
    const bucket = createPrivateBucket(this, config, instance);

    if (config.dns.mode === "route53") {
      createDnsRecord(this, config.dns, config.recordName, staticIp);
    }

    createOutputs(this, config, { instance, staticIp, bucket });
  }
}
