import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@open8/db";
import type { RadioMetadataActionType } from "@open8/types";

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

/**
 * Staff took this member off a channel: every token they were given for it until now stops
 * working. The other channels they hear aren't affected. They can still join again with a new one, which goes through the API.
 */
export async function revokeRadioTokens(
  membershipId: string,
  channelId: string,
  metadata: Record<string, unknown>
): Promise<void> {
  await db.insert(schema.radioConnectionMetadata).values({
    membershipId,
    channelId,
    action: "channel_left",
    metadata: { ...metadata, tokensRevokedAt: Date.now() }
  });
}

/** When {@link revokeRadioTokens} last ran for this member on this channel (ms), or 0. */
export async function radioTokensRevokedAt(
  membershipId: string,
  channelId: string
): Promise<number> {
  const { metadata, membershipId: member, channelId: channel, action } = schema.radioConnectionMetadata;
  const [row] = await db
    .select({ at: sql<string | null>`max((${metadata} ->> 'tokensRevokedAt')::bigint)` })
    .from(schema.radioConnectionMetadata)
    .where(and(eq(member, membershipId), eq(channel, channelId), eq(action, "channel_left")));
  return Number(row?.at ?? 0);
}
