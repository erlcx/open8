import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@open8/db";
import type { RadioDepartment } from "@open8/types";

/**
 * A member's resolved Radio identity — "callsign + name" (e.g. "2L-14 Dan"),
 * never a raw account/Roblox id. `callsign` is null when the member has no active
 * unit callsign or department callsign; `displayName` is the full label the client
 * and LiveKit show. `name` is the resolved person name without the callsign prefix.
 */
export interface RadioIdentity {
  membershipId: string;
  callsign: string | null;
  name: string;
  /** The label to render / stamp on the token: "callsign name", or just the name. */
  displayName: string;
  /** The member's profile image, so presence lists can show a face. */
  avatarUrl: string | null;
  /** The department the callsign belongs to, or their latest one without a callsign. */
  department: RadioDepartment | null;
}

const departmentColumns = {
  name: schema.departments.name,
  shortName: schema.departments.shortName,
  color: schema.departments.color
};

/**
 * Resolve a member's Radio display identity, in the spec's order:
 *   1. their active CAD unit callsign (they're on duty),
 *   2. else a `member_department_assignments.callsign` (any active assignment),
 *   3. else no callsign.
 * The name is the community display name (membership override → account name).
 * The result is used in the channel-list/presence payloads and stamped into the
 * LiveKit token identity/metadata — the client never sees account ids.
 */
export async function resolveRadioIdentity(membershipId: string): Promise<RadioIdentity> {
  const [membershipRow, activeUnit, deptAssignment] = await Promise.all([
    db
      .select({
        displayName: schema.communityMemberships.displayName,
        accountName: schema.platformAccounts.displayName,
        avatarUrl: schema.user.image
      })
      .from(schema.communityMemberships)
      .innerJoin(
        schema.platformAccounts,
        eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
      )
      .leftJoin(schema.user, eq(schema.platformAccounts.userId, schema.user.id))
      .where(eq(schema.communityMemberships.id, membershipId))
      .limit(1),
    // Active CAD unit (on duty) — highest-priority callsign source.
    db
      .select({ callsign: schema.cadUnits.callsign, department: departmentColumns })
      .from(schema.cadUnits)
      .leftJoin(schema.departments, eq(schema.cadUnits.departmentId, schema.departments.id))
      .where(and(eq(schema.cadUnits.membershipId, membershipId), isNull(schema.cadUnits.offDutyAt)))
      .limit(1),
    // Fallback: any active department assignment carrying a callsign (most recent).
    db
      .select({
        callsign: schema.memberDepartmentAssignments.callsign,
        department: departmentColumns
      })
      .from(schema.memberDepartmentAssignments)
      .innerJoin(
        schema.departments,
        eq(schema.memberDepartmentAssignments.departmentId, schema.departments.id)
      )
      .where(
        and(
          eq(schema.memberDepartmentAssignments.membershipId, membershipId),
          isNull(schema.memberDepartmentAssignments.removedAt)
        )
      )
      .orderBy(desc(schema.memberDepartmentAssignments.assignedAt))
  ]);

  const name = membershipRow[0]?.displayName?.trim() || membershipRow[0]?.accountName?.trim() || "Member";

  // Whichever gives the callsign gives the department too, so the plate matches it.
  const unit = activeUnit[0]?.callsign?.trim() ? activeUnit[0] : undefined;
  const source = unit ?? deptAssignment.find((row) => row.callsign?.trim());
  const callsign = source?.callsign?.trim() || null;

  return {
    membershipId,
    callsign,
    name,
    displayName: callsign ? `${callsign} ${name}` : name,
    avatarUrl: membershipRow[0]?.avatarUrl ?? null,
    department: source?.department ?? activeUnit[0]?.department ?? deptAssignment[0]?.department ?? null
  };
}
