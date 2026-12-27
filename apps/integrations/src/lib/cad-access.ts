import type { FastifyRequest } from "fastify";

import { env } from "./env";
import { forbidden, unauthorized } from "./errors";

interface CadAccessResponse {
  cad?: { canAccess?: boolean };
}

/**
 * Enforce CAD access for the live read/stream routes. The access resolver is the
 * platform API's single source of truth, so we forward the caller's session to
 * `GET /v1/cad/access` and gate on `canAccess` — the API's
 * community gate already rejects blocked/non-members. Throws 401 (no session) or
 * 403 (no CAD access), so callers must invoke this BEFORE hijacking the response.
 */
export async function assertCadAccess(request: FastifyRequest): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${env.apiServiceUrl}/v1/cad/access`, {
      headers: {
        cookie: request.headers.cookie ?? "",
        authorization: request.headers.authorization ?? "",
        "x-forwarded-for": request.ip
      }
    });
  } catch {
    // The API being unreachable is not the caller's fault, but we cannot confirm
    // access, so we must refuse rather than open the stream.
    throw forbidden("Could not verify CAD access right now. Try again in a moment.");
  }

  if (response.status === 401) {
    throw unauthorized();
  }
  if (!response.ok) {
    throw forbidden();
  }

  const body = (await response.json().catch(() => ({}))) as CadAccessResponse;
  if (!body.cad?.canAccess) {
    throw forbidden("You don't have CAD access in this community.");
  }
}
