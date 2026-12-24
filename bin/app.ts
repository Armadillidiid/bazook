import { App } from "aws-cdk-lib";
import { ENVIRONMENT, envConfig } from "../lib/config/environment.ts";
import { loadConfig } from "../lib/config/load-config.ts";
import { OpenCodeLightsailStack } from "../lib/stack/stack.ts";

const app = new App();
const config = loadConfig((key) => app.node.tryGetContext(key));

new OpenCodeLightsailStack(app, "OpenCodeLightsail", {
  config,
  env: { ...envConfig[ENVIRONMENT.PRODUCTION].env },
  description: "OpenCode server on one Lightsail instance: static IP, snapshots",
});
