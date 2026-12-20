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

export const createInstanceResources = (
  scope: Construct,
  config: ResolvedConfig,
): InstanceResources => {
  const instance = createInstance(scope, config);
  const staticIp = createStaticIp(scope, config, instance);
  return { instance, staticIp };
};
