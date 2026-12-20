/**
 * Stateless Lightsail instance and static IP. User data is rendered and
 * compressed at synthesis time; firewall rules are explicit inbound TCP rules
 * for PUBLIC_PORTS; the daily AutoSnapshot add-on runs at SNAPSHOT_TIME_OF_DAY.
 * The static IP (<instanceName>-ip) is attached to and depends on the instance
 * so the public address survives restarts and backs outputs and DNS.
 */
import { CfnInstance, CfnStaticIp } from "aws-cdk-lib/aws-lightsail";
import type { Construct } from "constructs";
import type { ResolvedConfig } from "../config/schema.ts";
import { compressUserData } from "../user-data/compress.ts";
import { renderUserData } from "../user-data/render.ts";
import { PUBLIC_PORTS, SNAPSHOT_TIME_OF_DAY, stackTags } from "./constants.ts";
import type { InstanceResources } from "./types.ts";

const createInstance = (scope: Construct, config: ResolvedConfig): CfnInstance =>
  new CfnInstance(scope, "Instance", {
    instanceName: config.instanceName,
    blueprintId: config.blueprintId,
    bundleId: config.bundleId,
    availabilityZone: config.availabilityZone,
    userData: compressUserData(renderUserData(config)),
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
    tags: stackTags(),
  });

const createStaticIp = (
  scope: Construct,
  config: ResolvedConfig,
  instance: CfnInstance,
): CfnStaticIp => {
  const staticIp = new CfnStaticIp(scope, "StaticIp", {
    staticIpName: `${config.instanceName}-ip`,
    attachedTo: instance.instanceName,
  });
  staticIp.node.addDependency(instance);
  return staticIp;
};

/** Builds the instance then its attached, dependent static IP. */
export const createInstanceResources = (
  scope: Construct,
  config: ResolvedConfig,
): InstanceResources => {
  const instance = createInstance(scope, config);
  const staticIp = createStaticIp(scope, config, instance);
  return { instance, staticIp };
};
