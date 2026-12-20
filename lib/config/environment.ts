/**
 * Project/environment identity shared by CDK configuration, stack synthesis, and
 * resource tags. Production account/region and shared domain feed schema defaults.
 */
export const PROJECT = "bazook";

export const ENVIRONMENT = {
  PRODUCTION: "production",
  STAGING: "staging",
  SHARED: "shared",
} as const;

export type EnvironmentName = (typeof ENVIRONMENT)[keyof typeof ENVIRONMENT];
export type DeployedEnvironment = Exclude<EnvironmentName, typeof ENVIRONMENT.SHARED>;

export const SHARED_DOMAIN = "akronrealty.co";

/** Production deployment target; `envConfig` passes these to the CDK stack. */
export const PRODUCTION_ENV = {
  account: "611411462849",
  region: "eu-west-2",
} as const;

export interface DeploymentEnvironmentConfig {
  readonly env?: {
    readonly account: string;
    readonly region: string;
  };
}

/**
 * CDK environment mapping for deployable environments only (`shared` is not a
 * deploy target). Production pins account/region; staging leaves env unset.
 */
export const envConfig = {
  [ENVIRONMENT.PRODUCTION]: {
    env: PRODUCTION_ENV,
  },
  [ENVIRONMENT.STAGING]: {},
} as const satisfies Record<DeployedEnvironment, DeploymentEnvironmentConfig>;
