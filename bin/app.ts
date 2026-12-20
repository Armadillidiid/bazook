import { App } from "aws-cdk-lib";
import { ENVIRONMENT, envConfig } from "../lib/config/environment.ts";
import { loadConfig } from "../lib/config/load-config.ts";
import { BazookLightsailStack } from "../lib/stack/stack.ts";

const app = new App();
const config = loadConfig((key) => app.node.tryGetContext(key));

new BazookLightsailStack(app, "BazookLightsail", {
  config,
  env: { ...envConfig[ENVIRONMENT.PRODUCTION].env },
  description: "Bazook OpenCode server on one Lightsail instance: static IP, snapshots",
});
