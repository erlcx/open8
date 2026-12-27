import { spawn } from "node:child_process";
import { resolve } from "node:path";

// Some editor-integrated terminals export this for their own Electron helper
// processes. If inherited, the real Electron binary behaves like plain Node and
// `electron.app` is undefined. Never carry it into the desktop dev process.
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const cli = resolve(import.meta.dirname, "../node_modules/electron-vite/bin/electron-vite.js");
const child = spawn(process.execPath, [cli, "dev"], {
  env,
  stdio: "inherit"
});

child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
