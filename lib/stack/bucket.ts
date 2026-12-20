import { RemovalPolicy } from "aws-cdk-lib";
import { CfnBucket, type CfnInstance } from "aws-cdk-lib/aws-lightsail";
import type { Construct } from "constructs";
import type { ResolvedConfig } from "../config/schema.ts";
import { BUCKET_BUNDLE_ID, stackTags } from "./constants.ts";

/**
 * Creates the private, retained Lightsail bucket accessible only to the instance
 * (no AWS keys). Object versioning and public overrides are disabled, the bucket
 * depends on the instance, and RemovalPolicy.RETAIN preserves secrets/backups
 * after stack destruction.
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
  return bucket;
};
