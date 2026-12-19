import { ENVIRONMENT } from "./constant.ts";

export const sharedConfia = {
  domain: "akronrealty.co",
} as const;

export const envConfig = {
  [ENVIRONMENT.PRODUCTION]: {
    env: {
      account: "168887250584",
      region: "eu-west-2",
    },
  },
  [ENVIRONMENT.STAGING]: {},
} satisfies Record<
  Exclude<
    (typeof ENVIRONMENT)[keyof typeof ENVIRONMENT],
    typeof ENVIRONMENT.SHARED
  >,
  unknown
>;
