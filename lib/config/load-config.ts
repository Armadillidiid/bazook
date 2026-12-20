import { CONFIG_CONTEXT_KEYS, configSchema, type ResolvedConfig } from "./schema.ts";

export type ContextReader = (key: string) => unknown;

export const loadConfig = (read: ContextReader): ResolvedConfig => {
  const context = Object.fromEntries(CONFIG_CONTEXT_KEYS.map((key) => [key, read(key)]));
  const result = configSchema.safeParse(context);
  if (!result.success) {
    throw new Error(result.error.issues.map((issue) => issue.message).join("\n"));
  }
  return result.data;
};
