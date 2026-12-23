import { CfnOutput } from "aws-cdk-lib";
import type { Construct } from "constructs";
import type { ResolvedConfig } from "../config/types.ts";
import { SSH_KEY_PREFIX, SSH_USER } from "./constants.ts";
import type { StackResources } from "./types.ts";

const openCodeUrl = (config: ResolvedConfig, publicIp: string): string =>
  config.tlsMode === "http"
    ? `http://${publicIp}`
    : `https://${config.hostname}`;

const sshCommand = (region: string, publicIp: string): string =>
  `ssh -i ~/.ssh/${SSH_KEY_PREFIX}-${region}.pem ${SSH_USER}@${publicIp}`;

/**
 * Emits the six stack outputs: PublicIp, BucketName, Hostname, InstanceName,
 * OpenCodeUrl, and SshCommand. BucketName is the configured durable bucket name.
 * OpenCodeUrl is https://<hostname> in auto TLS mode and http://<PublicIp> in
 * http mode; SshCommand uses the regional Lightsail default key path and
 * SSH_USER.
 */
export const createOutputs = (
  scope: Construct,
  config: ResolvedConfig,
  resources: StackResources,
): void => {
  const publicIp = resources.staticIp.attrIpAddress;
  new CfnOutput(scope, "PublicIp", { value: publicIp });
  new CfnOutput(scope, "BucketName", { value: resources.bucket.bucketName });
  new CfnOutput(scope, "Hostname", { value: config.hostname });
  new CfnOutput(scope, "InstanceName", {
    value: resources.instance.instanceName,
  });
  new CfnOutput(scope, "OpenCodeUrl", { value: openCodeUrl(config, publicIp) });
  new CfnOutput(scope, "SshCommand", {
    value: sshCommand(config.region, publicIp),
  });
};
