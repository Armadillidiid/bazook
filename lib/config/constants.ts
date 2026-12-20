import { PROJECT, PRODUCTION_ENV, SHARED_DOMAIN } from "./environment.ts";

export const DNS_MODES = ["manual", "route53"] as const;
export const TLS_MODES = ["auto", "http"] as const;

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

export const HOSTNAME_PATTERN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export const INSTANCE_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const IMAGE_ID_PATTERN = /^[a-z0-9]+(?:_[a-z0-9]+)+$/;
export const AVAILABILITY_ZONE_PATTERN = new RegExp(`^${PRODUCTION_ENV.region}[a-z]$`);
export const HOSTED_ZONE_ID_PATTERN = /^Z[A-Z0-9]{1,31}$/;
export const BUCKET_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
export const OPENCODE_VERSION_PATTERN =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?(?:\+[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/;
