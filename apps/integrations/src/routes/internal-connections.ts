import type { FastifyInstance, FastifyRequest } from "fastify";
import type { EncryptedSecret, ServiceReport } from "@openten8/types";

import { decryptSecret, encryptSecret, maskHint } from "../lib/crypto";
import { validationError } from "../lib/errors";
import { getLiveState } from "../live/store";
import { ErlcError, runErlcCommand, verifyErlcKey } from "../providers/erlc";

function requireServerKey(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw validationError("serverKey is required");
  }
  return value.trim();
}

/**
 * Secret-gated server-to-server routes (the `/internal/*` gate enforces the shared
 * secret). These are the only operations that touch the decryption key: verifying
 * a raw key and returning its ciphertext (connect/rotate), and testing a stored
 * connection. The API owns the rest of the `game_connections` row.
 */
export async function registerInternalConnectionRoutes(app: FastifyInstance) {
  // Verify a raw server key and return its encrypted form + a masked hint.
  app.post("/internal/erlc/prepare", async (request) => {
    const body = (request.body ?? {}) as { serverKey?: unknown };
    const serverKey = requireServerKey(body.serverKey);

    const result = await verifyErlcKey(serverKey);
    if (!result.ok) {
      return { ok: false as const, error: result.error };
    }
    return {
      ok: true as const,
      encrypted: encryptSecret(serverKey),
      hint: maskHint(serverKey),
      server: result.server
    };
  });

  // Test credentials supplied by the API, which owns the connection row.
  app.post("/internal/connections/test", async (request) => {
      const body = (request.body ?? {}) as { credentials?: EncryptedSecret };
      if (!body.credentials) {
        throw validationError("Connection has no stored key to test");
      }
      let serverKey: string;
      try {
        serverKey = decryptSecret(body.credentials);
      } catch {
        return { ok: false as const, error: "Stored key could not be decrypted" };
      }

      const result = await verifyErlcKey(serverKey);
      if (result.ok) {
        return { ok: true as const, server: result.server };
      }
      return { ok: false as const, error: result.error };
  });

  // For the CMS status page.
  app.get(
    "/internal/status",
    async (): Promise<ServiceReport> => ({ missing: [], problem: null })
  );

  // Current live snapshot (server-to-server seam).
  app.get("/internal/live", async () => ({ state: getLiveState() }));

  // Run an in-game command on the connected server. The API gates this
  // on the CAD command permission + audits it; here we just decrypt + execute and
  // surface structured errors (rate limit, rejected key, server offline).
  app.post(
    "/internal/command",
    async (request: FastifyRequest) => {
      const body = (request.body ?? {}) as {
        command?: unknown;
        credentials?: EncryptedSecret;
      };
      const command =
        typeof body.command === "string" && body.command.trim().length > 0 ? body.command.trim() : "";
      if (!command) {
        throw validationError("command is required");
      }

      if (!body.credentials) {
        return { ok: false as const, error: "No connected game server for this community", status: null };
      }

      let serverKey: string;
      try {
        serverKey = decryptSecret(body.credentials);
      } catch {
        return { ok: false as const, error: "Stored key could not be decrypted", status: null };
      }

      try {
        await runErlcCommand(serverKey, command);
        return { ok: true as const };
      } catch (err) {
        if (err instanceof ErlcError) {
          return { ok: false as const, error: err.message, status: err.status };
        }
        return { ok: false as const, error: "Unknown error running the command", status: null };
      }
    }
  );
}
