import { App } from "aws-cdk-lib";
import { ENVIRONMENT } from "../lib/constant.ts";
import { envConfig, loadConfig } from "../lib/config.ts";
import { BazookLightsailStack } from "../lib/stack.ts";

const app = new App();
const config = loadConfig((key) => app.node.tryGetContext(key));

new BazookLightsailStack(app, "BazookLightsail", {
  config,
  env: { ...envConfig[ENVIRONMENT.PRODUCTION].env },
  description: "Bazook OpenCode server on one Lightsail instance: static IP, snapshots",
});
