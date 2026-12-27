import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@open8/db";

import { lockBoard } from "../routes/cad-dispatch";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Put a call back in the queue once the last unit has left it. */
export async function reopenCallWithoutUnits(tx: Tx, callId: string) {
  await tx
    .update(schema.cadCalls)
    .set({ status: "pending", updatedAt: new Date() })
    .where(
      and(
        eq(schema.cadCalls.id, callId),
        inArray(schema.cadCalls.status, ["assigned", "active"]),
        sql`not exists (select 1 from ${schema.cadUnits} where ${schema.cadUnits.assignedCallId} = ${schema.cadCalls.id})`
      )
    );
}

/**
 * Take a member's active units off duty, e.g. because they were suspended. Returns how
 * many there were: publish the dispatch board after committing if it's any.
 */
export async function endMemberDuty(tx: Tx, membershipId: string, actorAccountId: string) {
  return endDuty(tx, eq(schema.cadUnits.membershipId, membershipId), actorAccountId);
}

/** Take a department's units off duty: one member's, or all of them when it closes. */
export async function endDepartmentDuty(
  tx: Tx,
  departmentId: string,
  actorAccountId: string,
  membershipId?: string
) {
  const where = and(
    eq(schema.cadUnits.departmentId, departmentId),
    membershipId ? eq(schema.cadUnits.membershipId, membershipId) : undefined
  );
  return endDuty(tx, where, actorAccountId);
}

async function endDuty(tx: Tx, where: SQL | undefined, actorAccountId: string) {
  await lockBoard(tx);
  const active = await tx.query.cadUnits.findMany({
    where: and(where, isNull(schema.cadUnits.offDutyAt))
  });
  const now = new Date();
  for (const unit of active) {
    await tx
      .update(schema.cadUnits)
      .set({ status: "off_duty", assignedCallId: null, offDutyAt: now, updatedAt: now })
      .where(eq(schema.cadUnits.id, unit.id));
    await tx
      .insert(schema.cadUnitStatusHistory)
      .values({ unitId: unit.id, status: "off_duty", actorAccountId });
    if (unit.assignedCallId) await reopenCallWithoutUnits(tx, unit.assignedCallId);
  }
  return active.length;
}
