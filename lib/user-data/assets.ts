import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const assetsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets");

export const readAsset = (asset: string): string => readFileSync(join(assetsDir, asset), "utf8");
