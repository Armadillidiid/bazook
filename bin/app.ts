import { App } from "aws-cdk-lib";
import { envConfig } from "../lib/config.ts";
import * as cdk from "aws-cdk-lib";

const app = new cdk.App();

// One Lightsail instance: static IP, bucket, snapshots
// new LightsailStack(app, "ExcalidashLightsail", {
//   env: {
//     account: envConfig[ENVIRONMENT.PRODUCTION].env.account,
//     region: envConfig[ENVIRONMENT.PRODUCTION].env.region,
//   },
//   environment: ENVIRONMENT.PRODUCTION,
// });
