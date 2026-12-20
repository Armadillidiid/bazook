import { PROJECT } from "../config/environment.ts";
import { DEPLOYMENT } from "../deployment/constants.ts";

export const PUBLIC_PORTS = [22, 80, 443] as const;
export const SNAPSHOT_TIME_OF_DAY = "03:00";
export const BUCKET_BUNDLE_ID = "small_1_0";
export const DNS_RECORD_TTL_MINUTES = 5;
export const SSH_KEY_PREFIX = "LightsailDefaultKey";
export const SSH_USER = DEPLOYMENT.user;

export const stackTags = (): Array<{ key: string; value: string }> => [
  { key: "project", value: PROJECT },
  { key: "managed-by", value: "cdk" },
];
