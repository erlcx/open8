import { db, schema } from "@openten8/db";
import type { RadioMetadataActionType } from "@openten8/types";

/**
 * Append a Radio connection-metadata event: operational history (join/leave,
 * transmit start/stop, connection failures) — never audio, transcripts, or media.
 * Distinct from the audit log (staff actions). Best-effort and never blocks the
 * request path; a metadata write failing must not fail a join or a webhook.
 */
export interface RadioMetadataInput {
  membershipId: string | null;
  channelId: string | null;
  action: RadioMetadataActionType;
  metadata?: Record<string, unknown>;
}

export async function recordRadioMetadata(input: RadioMetadataInput): Promise<void> {
  try {
    await db.insert(schema.radioConnectionMetadata).values({
      membershipId: input.membershipId,
      channelId: input.channelId,
      action: input.action,
      metadata: input.metadata ?? {}
    });
  } catch {
    // Metadata is history, not a gate — swallow so it never breaks the caller.
  }
}
