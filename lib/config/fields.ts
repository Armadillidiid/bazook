import { z } from "zod";
import { PRODUCTION_ENV } from "./environment.ts";
import {
  AVAILABILITY_ZONE_PATTERN,
  BUCKET_NAME_PATTERN,
  DEFAULTS,
  DNS_MODES,
  HOSTED_ZONE_ID_PATTERN,
  HOSTNAME_PATTERN,
  IMAGE_ID_PATTERN,
  INSTANCE_NAME_PATTERN,
  MAX_BACKUP_RETENTION_DAYS,
  OPENCODE_VERSION_PATTERN,
  TLS_MODES,
} from "./constants.ts";
import {
  backupRetentionError,
  invalidEnumValue,
  invalidValue,
  stringError,
} from "./errors.ts";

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

const backupRetentionDaysSchema = z
  .union([z.int(), z.string().regex(/^[0-9]+$/).transform(Number)], {
    error: backupRetentionError,
  })
  .pipe(
    z
      .int({ error: backupRetentionError })
      .min(1, { error: backupRetentionError })
      .max(MAX_BACKUP_RETENTION_DAYS, { error: backupRetentionError }),
  )
  .default(DEFAULTS.backupRetentionDays);

/** Field schemas keyed by CDK context key. */
export const configFields = {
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
};
