import { readAsset } from "./assets.ts";
import {
  BOOTSTRAP_ASSET,
  BOOTSTRAP_MARKER,
  BOOTSTRAP_PATH,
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

/*
  Lightsail prepends its own #!/bin/sh script to the user data, so our shebang
  becomes a comment and dash runs everything. The wrapper stays POSIX and hands
  the real script to bash.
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

export const renderUserData = (values: UserDataValues): string => {
  const bootstrapSource = readAsset(BOOTSTRAP_ASSET);
  if (!bootstrapSource.includes(FILES_PLACEHOLDER)) {
    throw new Error("bootstrap.sh is missing the file placeholder");
  }
  const files = INSTALLED_FILES.map((file) => renderInstalledFile(file, values)).join("\n");
  const rendered = substituteTokens(bootstrapSource.replace(FILES_PLACEHOLDER, files), values);
  assertNoResidualTokens(rendered);
  return wrapForLightsail(rendered);
};
