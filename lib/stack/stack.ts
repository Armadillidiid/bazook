import { Stack } from "aws-cdk-lib";
import type { Construct } from "constructs";
import { createPrivateBucket } from "./bucket.ts";
import { createDnsRecord } from "./dns.ts";
import { createInstanceResources } from "./instance.ts";
import { createOutputs } from "./outputs.ts";
import type { OpenCodeLightsailStackProps } from "./types.ts";

export type { OpenCodeLightsailStackProps } from "./types.ts";

/**
 * Composes one deployment in a single stack: instance and static IP,
 * private retained bucket accessible only to that instance, optional Route 53
 * A record (route53 mode only), and the five stack outputs. No secret values are
 * embedded in the template. Destroying the stack retains the bucket.
 */
export class OpenCodeLightsailStack extends Stack {
  constructor(
    scope: Construct,
    id: string,
    props: OpenCodeLightsailStackProps,
  ) {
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
