/**
 * Stack props and resource bundle contracts shared by stack builders and outputs.
 * config is already validated and resolved by loadConfig.
 */
import type { StackProps } from "aws-cdk-lib";
import type { CfnInstance, CfnStaticIp } from "aws-cdk-lib/aws-lightsail";
import type { ResolvedConfig } from "../config/types.ts";

export interface BazookLightsailStackProps extends StackProps {
  config: ResolvedConfig;
}

export interface InstanceResources {
  readonly instance: CfnInstance;
  readonly staticIp: CfnStaticIp;
}
