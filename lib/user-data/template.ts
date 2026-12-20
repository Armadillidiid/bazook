import type { TokenDefinition, UserDataValues } from "./types.ts";

const TOKEN_DELIMITER = "__";
const TOKEN_NAME_PATTERN = "[A-Z_]+";

const tokenPattern = (): RegExp =>
  new RegExp(`${TOKEN_DELIMITER}${TOKEN_NAME_PATTERN}${TOKEN_DELIMITER}`, "g");

const placeholder = (name: string): string => `${TOKEN_DELIMITER}${name}${TOKEN_DELIMITER}`;

const TOKEN_DEFINITIONS = [
  { name: "HOSTNAME", resolve: (values) => values.hostname },
  { name: "BUCKET", resolve: (values) => values.bucketName },
  { name: "REGION", resolve: (values) => values.region },
  { name: "OPENCODE_VERSION", resolve: (values) => values.opencodeVersion },
  { name: "BACKUP_RETENTION_DAYS", resolve: (values) => String(values.backupRetentionDays) },
] as const satisfies readonly TokenDefinition[];

export const substituteTokens = (text: string, values: UserDataValues): string =>
  TOKEN_DEFINITIONS.reduce(
    (result, definition) =>
      result.replaceAll(placeholder(definition.name), definition.resolve(values)),
    text,
  );

export const assertNoResidualTokens = (text: string): void => {
  const leftover = text.match(tokenPattern());
  if (leftover) {
    throw new Error(`Unreplaced user-data tokens: ${[...new Set(leftover)].join(", ")}`);
  }
};
