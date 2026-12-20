/**
 * Context schema and resolved configuration contract.
 *
 * Defaults/coercion: required strings fall back to DEFAULTS when undefined,
 * null, or empty; optional strings treat those as absent. opencodeVersion falls
 * back only for undefined/null (empty is rejected). backupRetentionDays defaults
 * to 30 and accepts an integer or all-digit string in 1..MAX_BACKUP_RETENTION_DAYS.
 * Invalid values throw context-keyed errors through loadConfig.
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
  (key: string, expected: string) =>
  (issue: IssueLike): string =>
    typeof issue.input === "string"
      ? invalidValue(key, expected)(issue)
      : stringError(key);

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
  { error: invalidValue("hostname", "must be a bare fully qualified domain name without a scheme") },
);

const instanceNameSchema = requiredString("instanceName", DEFAULTS.instanceName).refine(
  (value) => INSTANCE_NAME_PATTERN.test(value),
  { error: invalidValue("instanceName", "must be lowercase letters, digits, or hyphens") },
);

const bundleIdSchema = requiredString("bundleId", DEFAULTS.bundleId).refine(
  (value) => IMAGE_ID_PATTERN.test(value),
  { error: invalidValue("bundleId", "must look like medium_3_0") },
);

const blueprintIdSchema = requiredString("blueprintId", DEFAULTS.blueprintId).refine(
  (value) => IMAGE_ID_PATTERN.test(value),
  { error: invalidValue("blueprintId", "must look like ubuntu_24_04") },
);

const availabilityZoneSchema = requiredString(
  "availabilityZone",
  DEFAULTS.availabilityZone,
).refine((value) => AVAILABILITY_ZONE_PATTERN.test(value), {
  error: invalidValue(
    "availabilityZone",
    `must be an availability zone in ${PRODUCTION_ENV.region}`,
  ),
});

const opencodeVersionSchema = z.preprocess(
  (value) => (value === undefined || value === null ? DEFAULTS.opencodeVersion : value),
  z.string({ error: stringError("opencodeVersion") }).refine(
    (value) => OPENCODE_VERSION_PATTERN.test(value),
    { error: invalidValue("opencodeVersion", "must be a semantic version like 2.6.4") },
  ),
);

const dnsModeSchema = z.preprocess(
  (value) => withFallback(value, DEFAULTS.dnsMode),
  z.enum(DNS_MODES, {
    error: invalidEnumValue("dnsMode", 'must be "manual" or "route53"'),
  }),
);

const tlsModeSchema = z.preprocess(
  (value) => withFallback(value, DEFAULTS.tlsMode),
  z.enum(TLS_MODES, {
    error: invalidEnumValue("tlsMode", 'must be "auto" or "http"'),
  }),
);

const hostedZoneIdSchema = optionalString("hostedZoneId").refine(
  (value) => value === undefined || HOSTED_ZONE_ID_PATTERN.test(value),
  {
    error: invalidValue("hostedZoneId", "must be a Route 53 hosted zone ID like Z1234567890ABC"),
  },
);

const recordNameSchema = optionalString("recordName").refine(
  (value) => value === undefined || HOSTNAME_PATTERN.test(value),
  {
    error: invalidValue("recordName", "must be a bare fully qualified domain name without a scheme"),
  },
);

const bucketNameSchema = optionalString("bucketName").refine(
  (value) => value === undefined || BUCKET_NAME_PATTERN.test(value),
  {
    error: invalidValue(
      "bucketName",
      "must be 3-63 lowercase letters, digits, or hyphens, start and end with a letter or digit",
    ),
  },
);

const formatRetentionValue = (value: unknown): string =>
  typeof value === "string" ? JSON.stringify(value) : String(value);

const backupRetentionError = (value: unknown): string =>
  `Context "backupRetentionDays" must be a positive integer between 1 and ${MAX_BACKUP_RETENTION_DAYS}, got ${formatRetentionValue(value)}`;

const backupRetentionIssueError = (issue: IssueLike): string =>
  backupRetentionError(issue.input);

const backupRetentionDaysSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) return DEFAULTS.backupRetentionDays;
    if (typeof value === "string" && /^[0-9]+$/.test(value)) return Number(value);
    return value;
  },
  z
    .int({ error: backupRetentionIssueError })
    .min(1, { error: backupRetentionIssueError })
    .max(MAX_BACKUP_RETENTION_DAYS, { error: backupRetentionIssueError }),
);

const deriveBucketName = (instanceName: string, override: string | undefined): string =>
  override ?? `${instanceName}-${PRODUCTION_ENV.account}`;

/**
 * Validates raw context and transforms it into ResolvedConfig, applying defaults,
 * normalizing DNS, and deriving region/recordName/bucketName. See the module
 * comment for coercion and validation rules.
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
