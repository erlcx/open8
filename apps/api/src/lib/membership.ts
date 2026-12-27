import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { schema, type DbExecutor } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";
import type { AuditActionType } from "@open8/types";

import { ensureGrantableRank, giveRank } from "../routes/ranks";
import type { CommunityAccess } from "./access";
import { writeAudit } from "./audit";
import { forbidden, notFound, validationError } from "./errors";
import { uniqueSlug } from "./slug";

type Account = typeof schema.platformAccounts.$inferSelect;

/** Make an account that has never been a member an active one, with its history started. */
export async function addMember(
  tx: DbExecutor,
  account: Account,
  input: {
    actorAccountId: string;
    action: Extract<AuditActionType, "member.invited" | "member.joined" | "member.approved">;
    notes?: string | null;
    metadata?: Record<string, unknown>;
  }
) {
  const slug = await uniqueSlug(
    account.displayName ?? account.robloxUsername ?? "member",
    async (candidate) =>
      Boolean(
        await tx.query.communityMemberships.findFirst({
          where: eq(schema.communityMemberships.slug, candidate)
        })
      )
  );
  const [membership] = await tx
    .insert(schema.communityMemberships)
    .values({
      accountId: account.id,
      slug,
      status: "active",
      joinedAt: new Date(),
      robloxUserId: account.robloxUserId,
      robloxUsername: account.robloxUsername,
      notes: input.notes ?? null
    })
    .returning();

  // However they got in, they no longer need the invitation.
  if (account.robloxUserId) {
    await tx
      .delete(schema.pendingMembers)
      .where(eq(schema.pendingMembers.robloxUserId, account.robloxUserId));
  }

  const { actorAccountId, action, metadata = {} } = input;
  await tx
    .insert(schema.memberHistory)
    .values({ membershipId: membership.id, actorAccountId, action, metadata });
  await writeAudit(tx, {
    actorAccountId,
    area: "member",
    action,
    objectType: "community_membership",
    objectId: membership.id,
    metadata
  });
  return membership;
}

/** Where a new member goes. A rank is always one of the department's. */
export interface Placement {
  departmentId: string | null;
  rankId: string | null;
}

/** Whether the caller may bring new people in, and into this department and rank. */
export async function assertCanPlace(tx: DbExecutor, access: CommunityAccess, to: Placement) {
  if (!hasCommunityPermission(access.subject, "cms.members.manage")) throw forbidden();
  if (to.departmentId) await ensureLiveDepartment(tx, to.departmentId);
  if (to.rankId) {
    const { rank } = await ensureGrantableRank(tx, access, to.rankId);
    if (rank.departmentId !== to.departmentId) {
      throw validationError("The rank doesn't belong to that department");
    }
  }
}

/** Put an active member in a department and on one of its ranks, by the caller's authority. */
export async function placeMember(
  tx: DbExecutor,
  access: CommunityAccess,
  membershipId: string,
  to: Placement
) {
  if (!to.departmentId) return;
  await joinDepartment(tx, access.membership.accountId, to.departmentId, membershipId);
  if (to.rankId) await giveRank(tx, access, to.rankId, membershipId);
}

/** Put a member on a department's roster, with the next free callsign if it uses them. */
export async function joinDepartment(
  tx: DbExecutor,
  actorAccountId: string,
  departmentId: string,
  membershipId: string
) {
  const existing = await tx.query.memberDepartmentAssignments.findFirst({
    where: and(
      eq(schema.memberDepartmentAssignments.departmentId, departmentId),
      eq(schema.memberDepartmentAssignments.membershipId, membershipId),
      isNull(schema.memberDepartmentAssignments.removedAt)
    )
  });
  if (existing) return existing;

  // Locked, so two people joining at once don't get the same callsign.
  const department = await ensureLiveDepartment(tx, departmentId, true);
  const [assignment] = await tx
    .insert(schema.memberDepartmentAssignments)
    .values({
      departmentId,
      membershipId,
      assignedByAccountId: actorAccountId,
      callsign: await nextCallsign(tx, department)
    })
    .returning();
  return assignment;
}

async function ensureLiveDepartment(tx: DbExecutor, departmentId: string, lock = false) {
  const query = tx
    .select()
    .from(schema.departments)
    .where(and(eq(schema.departments.id, departmentId), isNull(schema.departments.archivedAt)));
  const [department] = await (lock ? query.for("no key update") : query);
  if (!department) throw notFound("Department was not found");
  return department;
}

/** The lowest number nobody in the department has, or null without a format or when it's full. */
async function nextCallsign(
  tx: DbExecutor,
  { id, callsignFormat }: Pick<typeof schema.departments.$inferSelect, "id" | "callsignFormat">
) {
  if (!callsignFormat) return null;
  const digits = callsignFormat.split("N").length - 1;

  const rows = await tx
    .select({ callsign: schema.memberDepartmentAssignments.callsign })
    .from(schema.memberDepartmentAssignments)
    .where(
      and(
        eq(schema.memberDepartmentAssignments.departmentId, id),
        isNull(schema.memberDepartmentAssignments.removedAt),
        isNotNull(schema.memberDepartmentAssignments.callsign)
      )
    );
  const taken = new Set(rows.map((row) => row.callsign));
  for (let number = 1; number < 10 ** digits; number++) {
    const padded = String(number).padStart(digits, "0");
    let next = 0;
    const callsign = callsignFormat.replace(/N/g, () => padded[next++]);
    if (!taken.has(callsign)) return callsign;
  }
  return null;
}
