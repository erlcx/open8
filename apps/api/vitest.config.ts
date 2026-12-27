import { defineConfig } from "vitest/config";

import { testDatabaseUrl } from "./test/database";

// Nothing listens here, so tests can never reach a real bot, CDN, or game server.
const UNREACHABLE = "http://127.0.0.1:9";

export default defineConfig({
  test: {
    globalSetup: "./test/global-setup.ts",
    fileParallelism: false,
    hookTimeout: 60_000,
    env: {
      DATABASE_URL: testDatabaseUrl,
      OWNER_ROBLOX_ID: "roblox-owner",
      BOT_SERVICE_URL: UNREACHABLE,
      CDN_SERVICE_URL: UNREACHABLE,
      INTEGRATIONS_SERVICE_URL: UNREACHABLE,
      LIVEKIT_HOST_URL: UNREACHABLE,
      DISCORD_CLIENT_ID: ""
    }
  }
});
