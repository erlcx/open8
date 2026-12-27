import "./lib/load-env";
import { closeOnSignal } from "@open8/service-config/server";

import { buildApp } from "./app";
import { env } from "./lib/env";
import { runMigrations } from "./lib/migrations";
import { seedPlatformImageAssetsWithRetry } from "./lib/system-assets";

// Contributors keep their own database up to date with `pnpm db:push`.
if (process.env.NODE_ENV === "production") {
  await runMigrations(new URL("../migrations", import.meta.url));
}

const app = await buildApp();

// Mirror the CDN system-asset manifest into the platform default-asset registry
// (idempotent) so scoped pickers can offer default rank insignia, department icons,
// and the ER:LC map. Retries in the background when the CDN isn't up yet.
seedPlatformImageAssetsWithRetry(app.log);

app.listen({
  host: "0.0.0.0",
  port: env.port
});

closeOnSignal(() => app.close());
