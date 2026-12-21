import { readAsset } from "./assets.ts";
import {
  BOOTSTRAP_ASSET,
  BOOTSTRAP_MARKER,
  BOOTSTRAP_PATH,
  COMMON_HELPER_ASSET,
  COMMON_HELPERS_PLACEHOLDER,
  FILE_MARKER,
  FILES_PLACEHOLDER,
} from "./constants.ts";
import { writeHeredoc } from "./heredoc.ts";
import { INSTALLED_FILES, resolveInstalledAsset } from "./manifest.ts";
import { assertNoResidualTokens, substituteTokens } from "./template.ts";
import type { InstalledFile, UserDataValues } from "./types.ts";

const renderInstalledFile = (file: InstalledFile, values: UserDataValues): string => {
  const asset = resolveInstalledAsset(file, values.tlsMode);
  const content = substituteTokens(readAsset(asset), values);
  return writeHeredoc({
    target: file.target,
    marker: FILE_MARKER,
    content,
    mode: file.mode,
    markerError: `${asset} contains the heredoc marker`,
    createParentDirectory: true,
  });
};

/**
 * Lightsail prepends its own #!/bin/sh script to user data, so our shebang
 * becomes a comment and dash would parse bash syntax. This wrapper stays POSIX,
 * writes the bash bootstrap to BOOTSTRAP_PATH (0700), and execs /bin/bash.
 */
const wrapForLightsail = (bashScript: string): string =>
  writeHeredoc({
    target: BOOTSTRAP_PATH,
    marker: BOOTSTRAP_MARKER,
    content: bashScript,
    mode: "0700",
    markerError: "bootstrap.sh contains the wrapper heredoc marker",
    leadingLines: ["#!/bin/sh"],
    trailingLines: [`exec /bin/bash ${BOOTSTRAP_PATH}`],
  });

/**
 * Pure renderer: requires both bootstrap placeholders, inlines opencode-common.sh,
 * injects heredoc installs from INSTALLED_FILES using the TLS-selected Caddyfile,
 * substitutes public config/deployment tokens, rejects residual tokens, then wraps
 * the bash bootstrap for Lightsail's prepended sh prefix. No secrets are accepted
 * or embedded.
 */
export const renderUserData = (values: UserDataValues): string => {
  const bootstrapSource = readAsset(BOOTSTRAP_ASSET);
  if (!bootstrapSource.includes(FILES_PLACEHOLDER)) {
    throw new Error("bootstrap.sh is missing the file placeholder");
  }
  if (!bootstrapSource.includes(COMMON_HELPERS_PLACEHOLDER)) {
    throw new Error("bootstrap.sh is missing the common helpers placeholder");
  }
  const commonHelpers = readAsset(COMMON_HELPER_ASSET);
  const files = INSTALLED_FILES.map((file) => renderInstalledFile(file, values)).join("\n");
  const rendered = substituteTokens(
    bootstrapSource
      .replace(COMMON_HELPERS_PLACEHOLDER, () => commonHelpers)
      .replace(FILES_PLACEHOLDER, () => files),
    values,
  );
  assertNoResidualTokens(rendered);
  return wrapForLightsail(rendered);
};
