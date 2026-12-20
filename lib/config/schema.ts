import { z } from "zod";
import { PROJECT, PRODUCTION_ENV, SHARED_DOMAIN } from "./environment.ts";

export type DnsMode = "manual" | "route53";
export type TlsMode = "auto" | "http";

export interface DnsManual {
  mode: "manual";
}

export interface DnsRoute53 {
  mode: "route53";
  hostedZoneId: string;
}

export type DnsConfig = DnsManual | DnsRoute53;

export const MAX_BACKUP_RETENTION_DAYS = 3650;

export const DEFAULTS = {
  hostname: `opencode.${SHARED_DOMAIN}`,
  instanceName: PROJECT,
  bundleId: "medium_3_0",
  blueprintId: "ubuntu_24_04",
  availabilityZone: `${PRODUCTION_ENV.region}a`,
  opencodeVersion: "2.6.4",
  dnsMode: "manual" as DnsMode,
  tlsMode: "auto" as TlsMode,
  backupRetentionDays: 30,
} as const;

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

const stringError = (key: string): string => `Context "${key}" must be a string`;

const withFallback = (value: unknown, fallback: string): unknown =>
  value === undefined || value === null || value === "" ? fallback : value;

const requiredString = (key: string, fallback: string) =>
  z.preprocess((value) => withFallback(value, fallback), z.string({ error: stringError(key) }));

const optionalString = (key: string) =>
  z.preprocess(
    (value) => (value === undefined || value === null || value === "" ? undefined : value),
    z.string({ error: stringError(key) }).optional(),
  );

const hostnameSchema = requiredString("hostname", DEFAULTS.hostname).refine(
  (value) => HOSTNAME_PATTERN.test(value),
  {
    error: (issue) =>
      `Context "hostname" must be a bare fully qualified domain name without a scheme, got "${String(issue.input)}"`,
  },
);

const instanceNameSchema = requiredString("instanceName", DEFAULTS.instanceName).refine(
  (value) => INSTANCE_NAME_PATTERN.test(value),
  {
    error: (issue) =>
      `Context "instanceName" must be lowercase letters, digits, or hyphens, got "${String(issue.input)}"`,
  },
);

const bundleIdSchema = requiredString("bundleId", DEFAULTS.bundleId).refine(
  (value) => IMAGE_ID_PATTERN.test(value),
  {
    error: (issue) =>
      `Context "bundleId" must look like medium_3_0, got "${String(issue.input)}"`,
  },
);

const blueprintIdSchema = requiredString("blueprintId", DEFAULTS.blueprintId).refine(
  (value) => IMAGE_ID_PATTERN.test(value),
  {
    error: (issue) =>
      `Context "blueprintId" must look like ubuntu_24_04, got "${String(issue.input)}"`,
  },
);

const availabilityZoneSchema = requiredString(
  "availabilityZone",
  DEFAULTS.availabilityZone,
).refine((value) => AVAILABILITY_ZONE_PATTERN.test(value), {
  error: (issue) =>
    `Context "availabilityZone" must be an availability zone in ${PRODUCTION_ENV.region}, got "${String(issue.input)}"`,
});

const opencodeVersionSchema = z.preprocess(
  (value) => (value === undefined || value === null ? DEFAULTS.opencodeVersion : value),
  z.string({ error: stringError("opencodeVersion") }).refine(
    (value) => OPENCODE_VERSION_PATTERN.test(value),
    {
      error: (issue) =>
        `Context "opencodeVersion" must be a semantic version like 2.6.4, got "${String(issue.input)}"`,
    },
  ),
);

const isDnsMode = (value: string): value is DnsMode =>
  value === "manual" || value === "route53";

const dnsModeSchema = requiredString("dnsMode", DEFAULTS.dnsMode)
  .refine(isDnsMode, {
    error: (issue) =>
      `Context "dnsMode" must be "manual" or "route53", got "${String(issue.input)}"`,
  })
  .transform((value): DnsMode => value);

const isTlsMode = (value: string): value is TlsMode => value === "auto" || value === "http";

const tlsModeSchema = requiredString("tlsMode", DEFAULTS.tlsMode)
  .refine(isTlsMode, {
    error: (issue) =>
      `Context "tlsMode" must be "auto" or "http", got "${String(issue.input)}"`,
  })
  .transform((value): TlsMode => value);

const hostedZoneIdSchema = optionalString("hostedZoneId").refine(
  (value) => value === undefined || HOSTED_ZONE_ID_PATTERN.test(value),
  {
    error: (issue) =>
      `Context "hostedZoneId" must be a Route 53 hosted zone ID like Z1234567890ABC, got "${String(issue.input)}"`,
  },
);

const recordNameSchema = optionalString("recordName").refine(
  (value) => value === undefined || HOSTNAME_PATTERN.test(value),
  {
    error: (issue) =>
      `Context "recordName" must be a bare fully qualified domain name without a scheme, got "${String(issue.input)}"`,
  },
);

const bucketNameSchema = optionalString("bucketName").refine(
  (value) => value === undefined || BUCKET_NAME_PATTERN.test(value),
  {
    error: (issue) =>
      `Context "bucketName" must be 3-63 lowercase letters, digits, or hyphens, start and end with a letter or digit, got "${String(issue.input)}"`,
  },
);

const formatRetentionValue = (value: unknown): string =>
  typeof value === "string" ? JSON.stringify(value) : String(value);

const backupRetentionError = (value: unknown): string =>
  `Context "backupRetentionDays" must be a positive integer between 1 and ${MAX_BACKUP_RETENTION_DAYS}, got ${formatRetentionValue(value)}`;

const backupRetentionDaysSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) return DEFAULTS.backupRetentionDays;
    if (typeof value === "number") return value;
    if (typeof value === "string" && /^[0-9]+$/.test(value)) return Number(value);
    return value;
  },
  z
    .number({ error: (issue) => backupRetentionError(issue.input) })
    .int({ error: (issue) => backupRetentionError(issue.input) })
    .min(1, { error: (issue) => backupRetentionError(issue.input) })
    .max(MAX_BACKUP_RETENTION_DAYS, { error: (issue) => backupRetentionError(issue.input) }),
);

const deriveBucketName = (instanceName: string, override: string | undefined): string =>
  override ?? `${instanceName}-${PRODUCTION_ENV.account}`;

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
      value.dnsMode === "route53"
        ? { mode: "route53", hostedZoneId: value.hostedZoneId! }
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

export type ResolvedConfig = z.infer<typeof configSchema>;
export type StackConfig = ResolvedConfig;
