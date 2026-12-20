import { ENVIRONMENT, PROJECT } from "./constant.ts";

export const sharedConfia = {
  domain: "akronrealty.co",
} as const;

export const envConfig = {
  [ENVIRONMENT.PRODUCTION]: {
    env: {
      account: "611411462849",
      region: "eu-west-2",
    },
  },
  [ENVIRONMENT.STAGING]: {},
} satisfies Record<
  Exclude<(typeof ENVIRONMENT)[keyof typeof ENVIRONMENT], typeof ENVIRONMENT.SHARED>,
  unknown
>;

export const REGION = envConfig[ENVIRONMENT.PRODUCTION].env.region;

export type DnsMode = "manual" | "route53";
export type TlsMode = "auto" | "http";

export interface StackConfig {
  hostname: string;
  instanceName: string;
  bundleId: string;
  blueprintId: string;
  availabilityZone: string;
  opencodeVersion: string;
  dnsMode: DnsMode;
  tlsMode: TlsMode;
  hostedZoneId?: string;
  recordName: string;
  bucketName?: string;
  backupRetentionDays: number;
}

export const DEFAULTS: StackConfig = {
  hostname: "opencode.akronrealty.co",
  instanceName: PROJECT,
  bundleId: "medium_3_0",
  blueprintId: "ubuntu_24_04",
  availabilityZone: `${REGION}a`,
  opencodeVersion: "2.6.4",
  dnsMode: "manual",
  tlsMode: "auto",
  recordName: "opencode.akronrealty.co",
  backupRetentionDays: 30,
};

const HOSTNAME_PATTERN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const INSTANCE_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IMAGE_ID_PATTERN = /^[a-z0-9]+(?:_[a-z0-9]+)+$/;
const AVAILABILITY_ZONE_PATTERN = new RegExp(`^${REGION}[a-z]$`);
const HOSTED_ZONE_ID_PATTERN = /^Z[A-Z0-9]{1,31}$/;
export const BUCKET_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const OPENCODE_VERSION_PATTERN =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?(?:\+[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/;

export const MAX_BACKUP_RETENTION_DAYS = 3650;

type ContextReader = (key: string) => unknown;

const readString = (read: ContextReader, key: keyof StackConfig, fallback: string): string => {
  const value = read(key);
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string") {
    throw new Error(`Context "${key}" must be a string`);
  }
  return value;
};

const readOptionalString = (read: ContextReader, key: keyof StackConfig): string | undefined => {
  const value = read(key);
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") {
    throw new Error(`Context "${key}" must be a string`);
  }
  return value;
};

const readBackupRetentionDays = (
  read: ContextReader,
  key: "backupRetentionDays",
  fallback: number,
): number => {
  const value = read(key);
  if (value === undefined || value === null) return fallback;
  let parsed: number;
  if (typeof value === "number") {
    parsed = value;
  } else if (typeof value === "string" && /^[0-9]+$/.test(value)) {
    parsed = Number(value);
  } else {
    throw new Error(
      `Context "${key}" must be a positive integer between 1 and ${MAX_BACKUP_RETENTION_DAYS}, got ${JSON.stringify(value)}`,
    );
  }
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_BACKUP_RETENTION_DAYS) {
    throw new Error(
      `Context "${key}" must be a positive integer between 1 and ${MAX_BACKUP_RETENTION_DAYS}, got ${typeof value === "string" ? JSON.stringify(value) : value}`,
    );
  }
  return parsed;
};

export const loadConfig = (read: ContextReader): StackConfig => {
  const rawVersion = read("opencodeVersion");
  if (rawVersion !== undefined && rawVersion !== null && typeof rawVersion !== "string") {
    throw new Error(`Context "opencodeVersion" must be a string`);
  }
  const hostname = readString(read, "hostname", DEFAULTS.hostname);
  const rawDnsMode = readString(read, "dnsMode", DEFAULTS.dnsMode);
  if (rawDnsMode !== "manual" && rawDnsMode !== "route53") {
    throw new Error(
      `Context "dnsMode" must be "manual" or "route53", got "${rawDnsMode}"`,
    );
  }
  const dnsMode: DnsMode = rawDnsMode;
  const rawTlsMode = readString(read, "tlsMode", DEFAULTS.tlsMode);
  if (rawTlsMode !== "auto" && rawTlsMode !== "http") {
    throw new Error(`Context "tlsMode" must be "auto" or "http", got "${rawTlsMode}"`);
  }
  const tlsMode: TlsMode = rawTlsMode;
  const config: StackConfig = {
    hostname,
    instanceName: readString(read, "instanceName", DEFAULTS.instanceName),
    bundleId: readString(read, "bundleId", DEFAULTS.bundleId),
    blueprintId: readString(read, "blueprintId", DEFAULTS.blueprintId),
    availabilityZone: readString(read, "availabilityZone", DEFAULTS.availabilityZone),
    opencodeVersion: typeof rawVersion === "string" ? rawVersion : DEFAULTS.opencodeVersion,
    dnsMode,
    tlsMode,
    recordName: readOptionalString(read, "recordName") ?? hostname,
    backupRetentionDays: readBackupRetentionDays(
      read,
      "backupRetentionDays",
      DEFAULTS.backupRetentionDays,
    ),
  };

  if (!HOSTNAME_PATTERN.test(config.hostname)) {
    throw new Error(
      `Context "hostname" must be a bare fully qualified domain name without a scheme, got "${config.hostname}"`,
    );
  }
  if (!HOSTNAME_PATTERN.test(config.recordName)) {
    throw new Error(
      `Context "recordName" must be a bare fully qualified domain name without a scheme, got "${config.recordName}"`,
    );
  }
  if (!INSTANCE_NAME_PATTERN.test(config.instanceName)) {
    throw new Error(
      `Context "instanceName" must be lowercase letters, digits, or hyphens, got "${config.instanceName}"`,
    );
  }
  if (!IMAGE_ID_PATTERN.test(config.bundleId)) {
    throw new Error(`Context "bundleId" must look like medium_3_0, got "${config.bundleId}"`);
  }
  if (!IMAGE_ID_PATTERN.test(config.blueprintId)) {
    throw new Error(
      `Context "blueprintId" must look like ubuntu_24_04, got "${config.blueprintId}"`,
    );
  }
  if (!AVAILABILITY_ZONE_PATTERN.test(config.availabilityZone)) {
    throw new Error(
      `Context "availabilityZone" must be an availability zone in ${REGION}, got "${config.availabilityZone}"`,
    );
  }
  if (!OPENCODE_VERSION_PATTERN.test(config.opencodeVersion)) {
    throw new Error(
      `Context "opencodeVersion" must be a semantic version like 2.6.4, got "${config.opencodeVersion}"`,
    );
  }
  const hostedZoneId = readOptionalString(read, "hostedZoneId");
  if (hostedZoneId !== undefined) {
    if (!HOSTED_ZONE_ID_PATTERN.test(hostedZoneId)) {
      throw new Error(
        `Context "hostedZoneId" must be a Route 53 hosted zone ID like Z1234567890ABC, got "${hostedZoneId}"`,
      );
    }
    config.hostedZoneId = hostedZoneId;
  }
  if (dnsMode === "route53" && hostedZoneId === undefined) {
    throw new Error(`Context "hostedZoneId" is required when dnsMode is "route53"`);
  }
  const bucketName = readOptionalString(read, "bucketName");
  if (bucketName !== undefined) {
    if (!BUCKET_NAME_PATTERN.test(bucketName)) {
      throw new Error(
        `Context "bucketName" must be 3-63 lowercase letters, digits, or hyphens, start and end with a letter or digit, got "${bucketName}"`,
      );
    }
    config.bucketName = bucketName;
  }

  return config;
};
