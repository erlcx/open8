import type { FastifyBaseLogger } from "fastify";

import { findCommunity } from "./access";
import { broadcastCadAccessChanged, recheckCadSubscribers } from "./cad-realtime";
import { enforceRadioAccess } from "./radio-enforce";
import { recheckRadioSubscribers } from "./radio-realtime";

/**
 * Run after committing anything that can change what someone may do: a member's
 * status, ranks, departments, or a rank's permissions. Open apps look up their access
 * again, and whoever lost it is taken off the CAD feed and the radio.
 */
export async function accessChanged(reason: string, log: FastifyBaseLogger) {
  broadcastCadAccessChanged(reason);
  try {
    await Promise.all([recheckCadSubscribers(), recheckRadioSubscribers()]);
    const community = await findCommunity();
    // Not awaited: a voice server that doesn't answer mustn't hold up a ban. Handles its own errors.
    if (community) void enforceRadioAccess(community, reason, log);
  } catch (err) {
    // The change is saved, and the regular re-check will catch up.
    log.error({ err, reason }, "couldn't apply an access change to open connections");
  }
}
