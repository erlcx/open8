import { cp, mkdir, rename, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = join(appDir, "../..");
const outputDir = join(appDir, "build");
const stagingDir = join(appDir, "build.next");

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: repoRoot,
      stdio: "inherit",
      shell: process.platform === "win32"
    });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} exited with ${code}`));
    });
    child.on("error", reject);
  });
}

await rm(stagingDir, { recursive: true, force: true });
await mkdir(stagingDir, { recursive: true });

for (const product of ["cms", "cad", "radio"]) {
  await run("pnpm", ["--filter", `@openten8/${product}`, "build"]);
}

await run("pnpm", [
  "--filter",
  "@openten8/web",
  "exec",
  "vite",
  "build",
  "--outDir",
  "build.next/launcher",
  "--emptyOutDir"
]);

for (const product of ["cms", "cad", "radio"]) {
  await cp(join(repoRoot, "apps", product, "dist"), join(stagingDir, product), {
    recursive: true
  });
}

await rm(outputDir, { recursive: true, force: true });
await rename(stagingDir, outputDir);

console.log("Combined OpenTen8 web artifact is ready in apps/web/build.");
