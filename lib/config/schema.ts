import { z } from "zod";
import { BUCKET_NAME_PATTERN } from "./constants.ts";
import { PRODUCTION_ENV } from "./environment.ts";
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
 * Derivation: region always comes from PRODUCTION_ENV. dns normalizes to
 * { mode: "manual" } outside route53 mode even when DNS context is supplied (it
 * is still validated); route53 requires hostedZoneId. recordName defaults to
 * hostname and is validated in every mode. bucketName defaults to
 * `${instanceName}-${account}` and the resolved name is validated even when derived.
 */
const deriveBucketName = (instanceName: string, override: string | undefined): string =>
  override ?? `${instanceName}-${PRODUCTION_ENV.account}`;

/** Validates raw context and transforms it into ResolvedConfig. */
export const configSchema = z
  .object(configFields)
  .superRefine((value, ctx) => {
    if (value.dnsMode === "route53" && value.hostedZoneId === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["hostedZoneId"],
        message: 'Context "hostedZoneId" is required when dnsMode is "route53"',
      });
    }

    if (value.bucketName !== undefined) return;
    const bucketName = deriveBucketName(value.instanceName, undefined);
    if (!BUCKET_NAME_PATTERN.test(bucketName)) {
      ctx.addIssue({
        code: "custom",
        path: ["bucketName"],
        message: `Context "bucketName": resolved bucketName "${bucketName}" must be 3-63 lowercase letters, digits, or hyphens, start and end with a letter or digit; configure bucketName or shorten instanceName`,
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
      availabilityZone: value.availabilityZone,
      opencodeVersion: value.opencodeVersion,
      region: PRODUCTION_ENV.region,
      dns,
      tlsMode: value.tlsMode,
      recordName: value.recordName ?? value.hostname,
      bucketName: deriveBucketName(value.instanceName, value.bucketName),
      backupRetentionDays: value.backupRetentionDays,
    };
  });
