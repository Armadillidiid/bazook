export const PROJECT = "bazook";

export const ENVIRONMENT = {
  PRODUCTION: "production",
  STAGING: "staging",
  SHARED: "shared",
} as const;

export type EnvironmentName = (typeof ENVIRONMENT)[keyof typeof ENVIRONMENT];
export type DeployedEnvironment = Exclude<EnvironmentName, typeof ENVIRONMENT.SHARED>;

export const SHARED_DOMAIN = "akronrealty.co";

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

export const envConfig = {
  [ENVIRONMENT.PRODUCTION]: {
    env: PRODUCTION_ENV,
  },
  [ENVIRONMENT.STAGING]: {},
} as const satisfies Record<DeployedEnvironment, DeploymentEnvironmentConfig>;
