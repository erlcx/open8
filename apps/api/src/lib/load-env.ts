import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotEnv } from "dotenv";

function findRepoEnvFile() {
  let currentDir = dirname(fileURLToPath(import.meta.url));

  while (true) {
    const candidate = join(currentDir, ".env");
    if (existsSync(candidate)) {
      return candidate;
    }

    const parentDir = dirname(currentDir);
    if (parentDir === currentDir) {
      return undefined;
    }

    currentDir = parentDir;
  }
}

const envFile = findRepoEnvFile();

if (envFile) {
  loadDotEnv({ path: envFile });
}
