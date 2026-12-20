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
 * `${instanceName}-${PRODUCTION_ENV.account}` and the resolved name is
 * validated even when derived.
 */
import { z } from "zod";
import { PROJECT, PRODUCTION_ENV, SHARED_DOMAIN } from "./environment.ts";

const DNS_MODES = ["manual", "route53"] as const;
/** `manual` creates no DNS resources; `route53` creates only an A record. */
export type DnsMode = (typeof DNS_MODES)[number];

const TLS_MODES = ["auto", "http"] as const;
/** `auto` serves hostname HTTPS via Caddy; `http` serves plain HTTP on port 80. */
export type TlsMode = (typeof TLS_MODES)[number];

export interface DnsManual {
  mode: "manual";
}

export interface DnsRoute53 {
  mode: "route53";
  hostedZoneId: string;
}

/** Normalized DNS setup after validation: route53 always carries a hosted zone. */
export type DnsConfig = DnsManual | DnsRoute53;

export const MAX_BACKUP_RETENTION_DAYS = 3650;

/** Context defaults; derived fields (bucketName, recordName, region) are filled in the schema transform. */
export const DEFAULTS = {
  hostname: `opencode.${SHARED_DOMAIN}`,
  instanceName: PROJECT,
  bundleId: "medium_3_0",
  blueprintId: "ubuntu_24_04",
  availabilityZone: `${PRODUCTION_ENV.region}a`,
  opencodeVersion: "2.6.4",
  dnsMode: "manual",
  tlsMode: "auto",
  backupRetentionDays: 30,
} as const;

/** Exact CDK context keys read by loadConfig. */
export const CONFIG_CONTEXT_KEYS = [
  "hostname",
  "instanceName",
  "bundleId",
  "blueprintId",
  "availabilityZone",
  "opencodeVersion",
  "dnsMode",
  "hostedZoneId",
  "tlsMode",
  "recordName",
  "bucketName",
  "backupRetentionDays",
] as const;

const HOSTNAME_PATTERN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const INSTANCE_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IMAGE_ID_PATTERN = /^[a-z0-9]+(?:_[a-z0-9]+)+$/;
const AVAILABILITY_ZONE_PATTERN = new RegExp(`^${PRODUCTION_ENV.region}[a-z]$`);
const HOSTED_ZONE_ID_PATTERN = /^Z[A-Z0-9]{1,31}$/;
const BUCKET_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const OPENCODE_VERSION_PATTERN =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?(?:\+[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/;

interface IssueLike {
  readonly input?: unknown;
}

const stringError = (key: string): string => `Context "${key}" must be a string`;

const invalidValue =
  (key: string, expected: string) =>
  (issue: IssueLike): string =>
    `Context "${key}" ${expected}, got "${String(issue.input)}"`;

const invalidEnumValue =
  (key: string, expected: string) => (issue: IssueLike) =>
    typeof issue.input === "string"
      ? invalidValue(key, expected)(issue)
      : stringError(key);

const hostnameSchema = z
  .string({ error: stringError("hostname") })
  .regex(HOSTNAME_PATTERN, {
    error: invalidValue("hostname", "must be a bare fully qualified domain name without a scheme"),
  })
  .default(DEFAULTS.hostname);

const instanceNameSchema = z
  .string({ error: stringError("instanceName") })
  .regex(INSTANCE_NAME_PATTERN, {
    error: invalidValue("instanceName", "must be lowercase letters, digits, or hyphens"),
  })
  .default(DEFAULTS.instanceName);

const bundleIdSchema = z
  .string({ error: stringError("bundleId") })
  .regex(IMAGE_ID_PATTERN, { error: invalidValue("bundleId", "must look like medium_3_0") })
  .default(DEFAULTS.bundleId);

const blueprintIdSchema = z
  .string({ error: stringError("blueprintId") })
  .regex(IMAGE_ID_PATTERN, { error: invalidValue("blueprintId", "must look like ubuntu_24_04") })
  .default(DEFAULTS.blueprintId);

const availabilityZoneSchema = z
  .string({ error: stringError("availabilityZone") })
  .regex(AVAILABILITY_ZONE_PATTERN, {
    error: invalidValue(
      "availabilityZone",
      `must be an availability zone in ${PRODUCTION_ENV.region}`,
    ),
  })
  .default(DEFAULTS.availabilityZone);

const opencodeVersionSchema = z
  .string({ error: stringError("opencodeVersion") })
  .regex(OPENCODE_VERSION_PATTERN, {
    error: invalidValue("opencodeVersion", "must be a semantic version like 2.6.4"),
  })
  .default(DEFAULTS.opencodeVersion);

const dnsModeSchema = z
  .enum(DNS_MODES, { error: invalidEnumValue("dnsMode", 'must be "manual" or "route53"') })
  .default(DEFAULTS.dnsMode);

const tlsModeSchema = z
  .enum(TLS_MODES, { error: invalidEnumValue("tlsMode", 'must be "auto" or "http"') })
  .default(DEFAULTS.tlsMode);

const hostedZoneIdSchema = z
  .string({ error: stringError("hostedZoneId") })
  .regex(HOSTED_ZONE_ID_PATTERN, {
    error: invalidValue("hostedZoneId", "must be a Route 53 hosted zone ID like Z1234567890ABC"),
  })
  .optional();

const recordNameSchema = z
  .string({ error: stringError("recordName") })
  .regex(HOSTNAME_PATTERN, {
    error: invalidValue("recordName", "must be a bare fully qualified domain name without a scheme"),
  })
  .optional();

const bucketNameSchema = z
  .string({ error: stringError("bucketName") })
  .regex(BUCKET_NAME_PATTERN, {
    error: invalidValue(
      "bucketName",
      "must be 3-63 lowercase letters, digits, or hyphens, start and end with a letter or digit",
    ),
  })
  .optional();

const backupRetentionError = (issue: IssueLike): string =>
  `Context "backupRetentionDays" must be an integer between 1 and ${MAX_BACKUP_RETENTION_DAYS}, got ${
    typeof issue.input === "string" ? JSON.stringify(issue.input) : String(issue.input)
  }`;

const backupRetentionDaysSchema = z
  .union(
    [z.int(), z.string().regex(/^[0-9]+$/).transform(Number)],
    { error: backupRetentionError },
  )
  .pipe(
    z
      .int({ error: backupRetentionError })
      .min(1, { error: backupRetentionError })
      .max(MAX_BACKUP_RETENTION_DAYS, { error: backupRetentionError }),
  )
  .default(DEFAULTS.backupRetentionDays);

const deriveBucketName = (instanceName: string, override: string | undefined): string =>
  override ?? `${instanceName}-${PRODUCTION_ENV.account}`;

/**
 * Validates raw context and transforms it into ResolvedConfig, applying defaults,
 * normalizing DNS, and deriving region/recordName/bucketName. See the module
 * comment for defaulting and validation rules.
 */
export const configSchema = z
  .object({
    hostname: hostnameSchema,
    instanceName: instanceNameSchema,
    bundleId: bundleIdSchema,
    blueprintId: blueprintIdSchema,
    availabilityZone: availabilityZoneSchema,
    opencodeVersion: opencodeVersionSchema,
    dnsMode: dnsModeSchema,
    hostedZoneId: hostedZoneIdSchema,
    tlsMode: tlsModeSchema,
    recordName: recordNameSchema,
    bucketName: bucketNameSchema,
    backupRetentionDays: backupRetentionDaysSchema,
  })
  .superRefine((value, ctx) => {
    if (value.dnsMode === "route53" && value.hostedZoneId === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["hostedZoneId"],
        message: `Context "hostedZoneId" is required when dnsMode is "route53"`,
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
  .transform((value) => {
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

/** Fully validated config consumed by the stack and user-data renderer. */
export type ResolvedConfig = z.infer<typeof configSchema>;
