import type { GameProvider as GameProviderId } from "@openten8/types";

import { erlcProvider } from "./erlc";
import type { GameProvider } from "./types";

/**
 * Registry of provider adapters keyed by provider id. ER:LC is the only one
 * registered today; `custom` (the Luau SDK) is push-based and reserved,
 * so it has no poll-based adapter here.
 */
const providers: Partial<Record<GameProviderId, GameProvider>> = {
  erlc: erlcProvider
};

export function getProvider(id: GameProviderId): GameProvider | undefined {
  return providers[id];
}
