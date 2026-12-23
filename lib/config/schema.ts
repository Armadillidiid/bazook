import { z } from "zod";
import { BUCKET_NAME_PATTERN } from "./constants.ts";
import { PROJECT, deploymentEnvironmentSchema } from "./environment.ts";
import { configFields } from "./fields.ts";
import type { DnsConfig, ResolvedConfig } from "./types.ts";

/**
 * Context schema and resolved configuration contract.
 *
 * Defaults apply only when a context value is missing (undefined). Optional
 * values are undefined when missing; empty strings and null are rejected.
 * backupRetentionDays defaults to 30 and accepts an integer or all-digit string
 * in 1..MAX_BACKUP_RETENTION_DAYS. Invalid values throw context-keyed errors
 * through loadConfig.
 *
 * Derivation: account and region come from the parsed CDK environment.
 * availabilityZone defaults to `<region>a` and is validated against the
 * resolved region. dns normalizes to { mode: "manual" } outside route53 mode
 * even when DNS context is supplied (it is still validated); route53 requires
 * hostedZoneId. recordName defaults to hostname and is validated in every mode.
 * bucketName defaults to `${PROJECT}-${account}`, independent of the disposable
 * runtime instanceName, and the resolved name is validated even when derived.
 * The bucket is provisioned outside this stack and survives stack replacement.
 */
const deriveBucketName = (
  account: string,
  override: string | undefined,
): string => override ?? `${PROJECT}-${account}`;

const availabilityZonePattern = (region: string): RegExp =>
  new RegExp(`^${region.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[a-z]$`);

/** Validates CDK context and the deployment environment, then derives resolved config. */
export const configSchema = z
  .object({
    ...configFields,
    environment: deploymentEnvironmentSchema,
  })
  .superRefine((value, ctx) => {
    if (ctx.issues.length > 0) return;

    if (value.dnsMode === "route53" && value.hostedZoneId === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["hostedZoneId"],
        message: 'Context "hostedZoneId" is required when dnsMode is "route53"',
      });
    }

    const availabilityZone =
      value.availabilityZone ?? `${value.environment.region}a`;
    if (
      !availabilityZonePattern(value.environment.region).test(availabilityZone)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["availabilityZone"],
        message: `Context "availabilityZone" must be an availability zone in ${value.environment.region}`,
      });
    }

    if (value.bucketName !== undefined) return;
    const bucketName = deriveBucketName(value.environment.account, undefined);
    if (!BUCKET_NAME_PATTERN.test(bucketName)) {
      ctx.addIssue({
        code: "custom",
        path: ["bucketName"],
        message: `Context "bucketName": resolved bucketName "${bucketName}" must be 3-63 lowercase letters, digits, or hyphens, start and end with a letter or digit; configure bucketName`,
      });
    }
  })
  .transform((value): ResolvedConfig => {
    const dns: DnsConfig =
      value.dnsMode === "route53" && value.hostedZoneId !== undefined
        ? { mode: "route53", hostedZoneId: value.hostedZoneId }
        : { mode: "manual" };

    return {
      hostname: value.hostname,
      instanceName: value.instanceName,
      bundleId: value.bundleId,
      blueprintId: value.blueprintId,
      availabilityZone:
        value.availabilityZone ?? `${value.environment.region}a`,
      opencodeVersion: value.opencodeVersion,
      region: value.environment.region,
      dns,
      tlsMode: value.tlsMode,
      recordName: value.recordName ?? value.hostname,
      bucketName: deriveBucketName(value.environment.account, value.bucketName),
      backupRetentionDays: value.backupRetentionDays,
    };
  });
