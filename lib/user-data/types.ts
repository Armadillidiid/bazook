import type { ResolvedConfig, TlsMode } from "../config/schema.ts";

export type UserDataValues = Pick<
  ResolvedConfig,
  "hostname" | "bucketName" | "region" | "opencodeVersion" | "backupRetentionDays" | "tlsMode"
>;

export interface TokenDefinition {
  readonly name: string;
  readonly resolve: (values: UserDataValues) => string;
}

export interface InstalledFile {
  readonly asset: string;
  readonly target: string;
  readonly mode: string;
  readonly tlsVariant?: Partial<Record<TlsMode, string>>;
}
