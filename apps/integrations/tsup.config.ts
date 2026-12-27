import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm"],
  clean: true,
  skipNodeModulesBundle: true,
  noExternal: [/^@openten8\//],
  env: { NODE_ENV: "production" }
});
