import type { GameProvider as GameProviderId, LiveServerState } from "@openten8/types";

/**
 * What a provider adapter needs to talk to one community's game server: the
 * decrypted credential (empty for push-based providers like the future SDK) and
 * the connection's settings.
 */
export interface ProviderContext {
  serverKey: string;
  settings: Record<string, unknown>;
}

/**
 * The provider abstraction. The CAD only ever consumes the normalized
 * `LiveServerState`; providers are the adapters that produce it. Methods are
 * optional so both poll-based providers (ER:LC: `fetchState`) and push-based ones
 * (the reserved `custom`/Luau SDK: `applyEvent` ingest) fit the same shape.
 */
export interface GameProvider {
  readonly id: GameProviderId;
  /** Pull a full snapshot (poll-based providers). */
  fetchState?(context: ProviderContext): Promise<LiveServerState>;
  /** Apply a verified webhook / SDK push onto the live state between polls. */
  applyEvent?(current: LiveServerState, event: unknown): Partial<LiveServerState> | null;
  /** Run an in-game action (the command proxy). */
  runCommand?(context: ProviderContext, command: string): Promise<void>;
}
