import type { TlsMode } from "../config/schema.ts";
import type { InstalledFile } from "./types.ts";

export const INSTALLED_FILES: readonly InstalledFile[] = [
  {
    asset: "fetch-secrets.sh",
    target: "/opt/opencode/bin/fetch-secrets.sh",
    mode: "0750",
  },
  {
    asset: "opencode-secrets.service",
    target: "/etc/systemd/system/opencode-secrets.service",
    mode: "0644",
  },
  {
    asset: "update.sh",
    target: "/opt/opencode/bin/update.sh",
    mode: "0750",
  },
  {
    asset: "backup-sync.sh",
    target: "/opt/opencode/bin/backup-sync.sh",
    mode: "0750",
  },
  {
    asset: "opencode.service",
    target: "/etc/systemd/system/opencode.service",
    mode: "0644",
  },
  {
    asset: "opencode-backup.cron",
    target: "/etc/cron.d/opencode-backup",
    mode: "0644",
  },
  {
    asset: "Caddyfile",
    target: "/etc/caddy/Caddyfile",
    mode: "0644",
    tlsVariant: { auto: "Caddyfile", http: "Caddyfile.http" },
  },
];

export const resolveInstalledAsset = (file: InstalledFile, tlsMode: TlsMode): string =>
  file.tlsVariant?.[tlsMode] ?? file.asset;
