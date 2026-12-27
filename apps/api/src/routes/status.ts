import type { FastifyInstance } from "fastify";
import { hasCommunityPermission } from "@openten8/permissions";

import { getCommunityAccess } from "../lib/access";
import { requireRequestContext } from "../lib/context";
import { forbidden } from "../lib/errors";
import { checkStatus } from "../lib/status";

export async function registerStatusRoutes(app: FastifyInstance) {
  app.get("/v1/status", async (request) => {
    const access = await getCommunityAccess(await requireRequestContext(request));
    if (!hasCommunityPermission(access.subject, "cms.community.update")) {
      throw forbidden();
    }
    return { checks: await checkStatus(access.community) };
  });
}
