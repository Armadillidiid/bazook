import { CfnDeletionPolicy, RemovalPolicy } from "aws-cdk-lib";
import { CfnBucket, type CfnInstance } from "aws-cdk-lib/aws-lightsail";
import type { Construct } from "constructs";
import type { ResolvedConfig } from "../config/types.ts";
import { BUCKET_BUNDLE_ID, stackTags } from "./constants.ts";

/**
 * Creates the private, retained Lightsail bucket owned by the single Bazook
 * stack. The bucket uses a stable configured name independent of the disposable
 * instance, accepts access only from the instance via
 * resourcesReceivingAccess, disables versioning and public overrides, depends
 * on the instance, and retains data on stack removal or replacement.
 */
export const createPrivateBucket = (
  scope: Construct,
  config: ResolvedConfig,
  instance: CfnInstance,
): CfnBucket => {
  const bucket = new CfnBucket(scope, "Bucket", {
    bucketName: config.bucketName,
    bundleId: BUCKET_BUNDLE_ID,
    objectVersioning: false,
    accessRules: { objectAccess: "private", allowPublicOverrides: false },
    resourcesReceivingAccess: [instance.instanceName],
    tags: stackTags(),
  });
  bucket.node.addDependency(instance);
  bucket.applyRemovalPolicy(RemovalPolicy.RETAIN);
  bucket.cfnOptions.updateReplacePolicy = CfnDeletionPolicy.RETAIN;
  return bucket;
};
