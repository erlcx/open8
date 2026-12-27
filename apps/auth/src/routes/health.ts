import type { FastifyInstance } from "fastify";
import { isInternalSecret } from "@open8/service-config";

import { env } from "../lib/env";

export async function registerHealthRoutes(app: FastifyInstance) {
  app.get("/health", async () => ({
    ok: true,
    service: "open8-auth"
  }));

  /** For the CMS status page, asked for by the API. */
  app.get("/internal/status", async (request, reply) => {
    if (!isInternalSecret(request.headers["x-internal-secret"])) {
      return reply
        .status(401)
        .send({ error: { code: "unauthorized", message: "Invalid internal secret" } });
    }
    return {
      missing: [
        ...(env.robloxClientId ? [] : ["ROBLOX_CLIENT_ID"]),
        ...(env.robloxClientSecret ? [] : ["ROBLOX_CLIENT_SECRET"])
      ],
      linkMissing: [
        ...(env.discordClientId ? [] : ["DISCORD_CLIENT_ID"]),
        ...(env.discordClientSecret ? [] : ["DISCORD_CLIENT_SECRET"])
      ],
      problem: null
    };
  });
}
