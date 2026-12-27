import { and, asc, eq, gt, isNull, lte } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import type { PanicAlert } from "@open8/types";

const { communityMemberships, panicAlerts, platformAccounts, radioChannels } = schema;

/** An alert nobody cleared stops counting after this long. */
const EXPIRES_MS = 30 * 60_000;

const stillOpen = () =>
  and(isNull(panicAlerts.clearedAt), gt(panicAlerts.raisedAt, new Date(Date.now() - EXPIRES_MS)));

/** Everyone calling for help right now, whoever has waited longest first. */
export async function loadOpenPanics(exec: DbExecutor = db): Promise<PanicAlert[]> {
  const rows = await exec
    .select({
      alert: panicAlerts,
      channelName: radioChannels.name,
      answeredBy: platformAccounts.displayName,
      answeredAs: communityMemberships.displayName
    })
    .from(panicAlerts)
    .leftJoin(radioChannels, eq(panicAlerts.channelId, radioChannels.id))
    .leftJoin(platformAccounts, eq(panicAlerts.acknowledgedByAccountId, platformAccounts.id))
    .leftJoin(communityMemberships, eq(communityMemberships.accountId, platformAccounts.id))
    .where(stillOpen())
    .orderBy(asc(panicAlerts.raisedAt));

  return rows.map(({ alert, channelName, answeredBy, answeredAs }) => ({
    id: alert.id,
    membershipId: alert.membershipId,
    callsign: alert.callsign,
    name: alert.name,
    channelId: alert.channelId,
    channelName,
    raisedAt: alert.raisedAt.toISOString(),
    acknowledgedAt: alert.acknowledgedAt?.toISOString() ?? null,
    acknowledgedByName: answeredAs ?? answeredBy
  }));
}

/** Clear the ones that ran out. Returns whether there were any. */
export async function clearExpiredPanics(): Promise<boolean> {
  const cleared = await db
    .update(panicAlerts)
    .set({ clearedAt: new Date() })
    .where(
      and(
        isNull(panicAlerts.clearedAt),
        lte(panicAlerts.raisedAt, new Date(Date.now() - EXPIRES_MS))
      )
    )
    .returning({ id: panicAlerts.id });
  return cleared.length > 0;
}

export async function hasOpenPanic(membershipId: string, tx: DbExecutor = db): Promise<boolean> {
  const row = await tx.query.panicAlerts.findFirst({
    where: and(eq(panicAlerts.membershipId, membershipId), stillOpen()),
    columns: { id: true }
  });
  return Boolean(row);
}

/** End a member's alert, expired or not. Returns whether there was one. */
export async function clearMemberPanic(tx: DbExecutor, membershipId: string): Promise<boolean> {
  const cleared = await tx
    .update(panicAlerts)
    .set({ clearedAt: new Date() })
    .where(and(eq(panicAlerts.membershipId, membershipId), isNull(panicAlerts.clearedAt)))
    .returning({ id: panicAlerts.id });
  return cleared.length > 0;
}
