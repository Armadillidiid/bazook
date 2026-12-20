import { gzipSync } from "node:zlib";
import { USER_DATA_STUB_PATH } from "./constants.ts";

export const MAX_USER_DATA_BYTES = 16 * 1024;

/*
  Lightsail rejects user data over 16 KB. Compress the rendered bootstrap with
  gzip+base64 behind a tiny POSIX stub so larger assets still fit the limit.
*/
export const compressUserData = (script: string): string => {
  const encoded = gzipSync(Buffer.from(script, "utf8")).toString("base64");
  const compressed = [
    "#!/bin/sh",
    "set -eu",
    `echo '${encoded}' | base64 -d | gzip -dc > ${USER_DATA_STUB_PATH}`,
    `chmod 0700 ${USER_DATA_STUB_PATH}`,
    `exec /bin/sh ${USER_DATA_STUB_PATH}`,
    "",
  ].join("\n");
  if (Buffer.byteLength(compressed, "utf8") > MAX_USER_DATA_BYTES) {
    throw new Error("Compressed user data still exceeds the Lightsail 16 KB limit");
  }
  return compressed;
};
