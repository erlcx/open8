import type { FastifyRequest } from "fastify";

import { env, REQUEST_TIMEOUT_MS } from "./env";
import { forbidden, serviceUnavailable, unauthorized } from "./errors";

const couldNotVerify = () =>
  serviceUnavailable("Could not verify CAD access right now. Try again in a moment.");

interface CadAccessResponse {
  cad?: { canAccess?: boolean };
}

/**
 * Enforce CAD access for the live read/stream routes. The access resolver is the
 * platform API's single source of truth, so we forward the caller's session to
 * `GET /v1/cad/access` and gate on `canAccess` — the API's
 * community gate already rejects blocked/non-members. Throws 401 (no session), 403
 * (no CAD access) or 503 (couldn't ask), so call it BEFORE hijacking the response.
 */
export async function assertCadAccess(request: FastifyRequest): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${env.apiServiceUrl}/v1/cad/access`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        cookie: request.headers.cookie ?? "",
        authorization: request.headers.authorization ?? "",
        "x-forwarded-for": request.ip
      }
    });
  } catch {
    throw couldNotVerify();
  }

  if (response.status === 401) {
    throw unauthorized();
  }
  if (response.status >= 500 || response.status === 429) {
    throw couldNotVerify();
  }
  if (!response.ok) {
    throw forbidden();
  }

  const body = (await response.json().catch(() => ({}))) as CadAccessResponse;
  if (!body.cad?.canAccess) {
    throw forbidden("You don't have CAD access in this community.");
  }
}
