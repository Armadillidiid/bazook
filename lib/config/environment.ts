import { z } from "zod";

/**
 * Project/environment identity shared by CDK configuration, stack synthesis, and
 * resource tags. The production account and region are parsed from the CDK
 * environment (`CDK_DEFAULT_ACCOUNT` required, `CDK_DEFAULT_REGION` defaulting
 * to eu-west-2); shared domain feeds schema defaults.
 */
export const PROJECT = "opencode-lightsail";

export const ENVIRONMENT = {
  PRODUCTION: "production",
  STAGING: "staging",
  SHARED: "shared",
} as const;

export type EnvironmentName = (typeof ENVIRONMENT)[keyof typeof ENVIRONMENT];
export type DeployedEnvironment = Exclude<EnvironmentName, typeof ENVIRONMENT.SHARED>;

export const SHARED_DOMAIN = "example.com";

export const DEFAULT_REGION = "eu-west-2";

const missingAccountError =
  'Missing required environment variable "CDK_DEFAULT_ACCOUNT": set it to the target AWS account ID';

/** CDK environment variables parsed into the deployment target. */
export const deploymentEnvironmentSchema = z
  .object({
    CDK_DEFAULT_ACCOUNT: z
      .string({ error: missingAccountError })
      .trim()
      .min(1, { error: missingAccountError }),
    CDK_DEFAULT_REGION: z
      .string()
      .trim()
      .optional()
      .transform((region) => region || DEFAULT_REGION),
  })
  .transform(({ CDK_DEFAULT_ACCOUNT, CDK_DEFAULT_REGION }) => ({
    account: CDK_DEFAULT_ACCOUNT,
    region: CDK_DEFAULT_REGION,
  }));

export type DeploymentEnvironment = z.infer<typeof deploymentEnvironmentSchema>;

export interface DeploymentEnvironmentConfig {
  readonly env?: DeploymentEnvironment;
}

/**
 * CDK environment mapping for deployable environments only (`shared` is not a
 * deploy target). Production parses account/region from the CDK environment;
 * staging leaves env unset.
 */
export const envConfig = {
  get [ENVIRONMENT.PRODUCTION]() {
    return { env: deploymentEnvironmentSchema.parse(process.env) };
  },
  [ENVIRONMENT.STAGING]: {},
} as const satisfies Record<DeployedEnvironment, DeploymentEnvironmentConfig>;
