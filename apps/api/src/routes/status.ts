import type { FastifyInstance } from "fastify";
import { hasCommunityPermission } from "@open8/permissions";
import type { StatusCheck } from "@open8/types";

import { getCommunityAccess } from "../lib/access";
import { requireRequestContext } from "../lib/context";
import { forbidden } from "../lib/errors";
import { checkStatus } from "../lib/status";

const everything: StatusCheck["key"][] = ["sign_in", "discord", "game_server", "radio", "images"];

export async function registerStatusRoutes(app: FastifyInstance) {
  /** Whoever manages one connection sees how that one is doing, and nothing else. */
  app.get("/v1/status", async (request) => {
    const { subject, community } = await getCommunityAccess(await requireRequestContext(request));
    const seesAll = hasCommunityPermission(subject, "cms.community.update");
    const keys = everything.filter(
      (key) =>
        seesAll ||
        (key === "discord" && hasCommunityPermission(subject, "cms.discord.manage")) ||
        (key === "game_server" && hasCommunityPermission(subject, "cms.integrations.manage"))
    );
    if (keys.length === 0) {
      throw forbidden();
    }
    return { checks: await checkStatus(community, keys) };
  });
}
