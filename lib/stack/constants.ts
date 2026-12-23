/**
 * Stack-only infrastructure constants. Firewall ports are listed explicitly
 * because specifying ports replaces Lightsail defaults; they open as inbound TCP
 * to IPv4 and IPv6. Daily AutoSnapshot runs at 03:00 UTC, before the 04:30 UTC
 * nightly backup. The private Lightsail bucket uses the small_1_0 bundle.
 */
import { PROJECT } from "../config/environment.ts";
import { DEPLOYMENT } from "../deployment/constants.ts";

export const PUBLIC_PORTS = [22, 80, 443] as const;
export const SNAPSHOT_TIME_OF_DAY = "03:00";
export const BUCKET_BUNDLE_ID = "small_1_0";
export const DNS_RECORD_TTL_MINUTES = 5;
export const SSH_KEY_PREFIX = "LightsailDefaultKey";
export const SSH_USER = DEPLOYMENT.user;

/** Tags applied to every tagged stack resource (project, managed-by). */
export const stackTags = (): Array<{ key: string; value: string }> => [
  { key: "project", value: PROJECT },
  { key: "managed-by", value: "cdk" },
];
