import type { ResolvedConfig, TlsMode } from "../config/schema.ts";

/** Public values allowed in user-data tokens; deliberately excludes secrets. */
export type UserDataValues = Pick<
  ResolvedConfig,
  "hostname" | "bucketName" | "region" | "opencodeVersion" | "backupRetentionDays" | "tlsMode"
>;

/** Maps a token name to its string value for substitution. */
export interface TokenDefinition {
  readonly name: string;
  readonly resolve: (values: UserDataValues) => string;
}

/** Installed asset entry: source asset, target path, mode, optional TLS-specific variant. */
export interface InstalledFile {
  readonly asset: string;
  readonly target: string;
  readonly mode: string;
  readonly tlsVariant?: Partial<Record<TlsMode, string>>;
}
