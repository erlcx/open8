import { and, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import {
  canAccessCommunity,
  canRankGrant,
  hasCommunityPermission,
  isCommunityOwner,
  rankPermissionKeys,
  type PermissionAssignment,
  type PermissionKey,
  type PermissionScope,
  type PermissionSubject
} from "@open8/permissions";

import type { ActorContext } from "./context";
import { forbidden, notFound } from "./errors";
import { isUuid } from "./parse";

/** The site's one community, or undefined before it has been set up. */
export async function findCommunity() {
  return db.query.community.findFirst();
}

/** The community for callers who don't have to be members of it. */
export async function requireCommunity() {
  const community = await findCommunity();
  if (!community) {
    throw notFound("This site hasn't been set up yet");
  }
  return community;
}

export interface CommunityAccess {
  community: typeof schema.community.$inferSelect;
  membership: typeof schema.communityMemberships.$inferSelect;
  subject: PermissionSubject;
  /** Whether the caller may use "view as role" (the real owner or a community admin). */
  canPreview: boolean;
  /** The rank currently being previewed as, or null when not previewing. */
  preview: { rankId: string | null };
}

/**
 * Resolve the caller's access to the community: its row, the caller's membership
 * in it, and the {@link PermissionSubject} used for every permission
 * check. Throws not-found when the caller isn't a member and forbidden
 * when their membership can't access the community. Shared by all platform routes.
 *
 * Honors "view as role": when an eligible caller (owner or community admin) sends
 * a valid `viewAsRankId`, the returned subject is rebuilt from that rank (plus the
 * "Everyone" baseline) so the whole API faithfully reflects what that rank sees.
 * Preview is read-only — a mutating request while previewing is rejected.
 */
export async function getCommunityAccess(context: ActorContext): Promise<CommunityAccess> {
  const accountId = context.account.id;
  const row = await db
    .select({
      community: schema.community,
      membership: schema.communityMemberships
    })
    .from(schema.community)
    .innerJoin(schema.communityMemberships, eq(schema.communityMemberships.accountId, accountId))
    .limit(1);

  if (!row[0]) {
    throw notFound("Community was not found");
  }

  const community = row[0].community;
  const { baseline, assignments, hasCommunityAdminRank } = await loadMembershipPermissions(
    row[0].membership.id
  );

  const realSubject: PermissionSubject = {
    accountId,
    communityOwnerAccountId: community.ownerAccountId,
    membershipStatus: row[0].membership.status,
    permissions: assignments
  };

  if (!canAccessCommunity(realSubject)) {
    throw forbidden();
  }

  // Eligibility is computed from the real identity/ranks, before any swap.
  const canPreview = isCommunityOwner(realSubject) || hasCommunityAdminRank;

  let subject = realSubject;
  let previewRankId: string | null = null;

  if (isUuid(context.viewAsRankId) && canPreview) {
    const targetRank = await db.query.ranks.findFirst({
      where: and(eq(schema.ranks.id, context.viewAsRankId), isNull(schema.ranks.archivedAt))
    });

    // A stale/foreign rank id is ignored (acts as no preview) rather than failing
    // navigation; the client owns the value.
    if (targetRank) {
      // Preview is read-only: reject mutations before swapping the subject so a
      // previewing owner can never act with their real authority.
      if (context.isMutating) {
        throw forbidden('Exit "View as" to make changes.');
      }

      subject = {
        accountId,
        communityOwnerAccountId: community.ownerAccountId,
        membershipStatus: "active",
        previewAsNonOwner: true,
        permissions: [...baseline, ...rankAssignments(targetRank)]
      };
      previewRankId = targetRank.id;
    }
  }

  return {
    community,
    membership: row[0].membership,
    subject,
    canPreview,
    preview: { rankId: previewRankId }
  };
}

/**
 * Build a {@link PermissionSubject} for a membership id outside of a request — used
 * by Radio's background access enforcement and moderation, which re-resolve a
 * connected participant's permissions (no HTTP context, no "view as"). Returns null
 * when the membership isn't in the community. Mirrors the real-subject construction
 * in {@link getCommunityAccess}.
 */
export async function loadMembershipSubject(
  community: typeof schema.community.$inferSelect,
  membershipId: string
): Promise<PermissionSubject | null> {
  const membership = await db.query.communityMemberships.findFirst({
    where: eq(schema.communityMemberships.id, membershipId)
  });
  if (!membership) {
    return null;
  }

  const { assignments } = await loadMembershipPermissions(membership.id);
  return {
    accountId: membership.accountId,
    communityOwnerAccountId: community.ownerAccountId,
    membershipStatus: membership.status,
    permissions: assignments
  };
}

/** A rank's stored permissions, expanded to scoped assignments (admin → all keys). */
type RankPermissionSource = {
  permissions: string[];
  departmentId: string | null;
  isAdmin: boolean;
};

function rankAssignments(rank: RankPermissionSource): PermissionAssignment[] {
  const scope: PermissionScope = rank.departmentId ? "department" : "community";
  const keys = rank.isAdmin ? rankPermissionKeys(scope) : rank.permissions;
  const assignments: PermissionAssignment[] = [];
  for (const key of keys) {
    if (!canRankGrant(key, scope)) continue;
    assignments.push({ key: key as PermissionKey, scope, departmentId: rank.departmentId });
  }
  return assignments;
}

/**
 * The ranks that count for these members right now. A department rank only does while its
 * holder is in the department and the department isn't archived.
 */
export async function loadActiveRanks(tx: DbExecutor, membershipIds: string[]) {
  return tx
    .select({
      membershipId: schema.memberRankAssignments.membershipId,
      permissions: schema.ranks.permissions,
      departmentId: schema.ranks.departmentId,
      isAdmin: schema.ranks.isAdmin,
      position: schema.ranks.position
    })
    .from(schema.memberRankAssignments)
    .innerJoin(schema.ranks, eq(schema.memberRankAssignments.rankId, schema.ranks.id))
    .leftJoin(
      schema.departments,
      and(eq(schema.ranks.departmentId, schema.departments.id), isNull(schema.departments.archivedAt))
    )
    .leftJoin(
      schema.memberDepartmentAssignments,
      and(
        eq(schema.memberDepartmentAssignments.departmentId, schema.departments.id),
        eq(
          schema.memberDepartmentAssignments.membershipId,
          schema.memberRankAssignments.membershipId
        ),
        isNull(schema.memberDepartmentAssignments.removedAt)
      )
    )
    .where(
      and(
        inArray(schema.memberRankAssignments.membershipId, membershipIds),
        isNull(schema.memberRankAssignments.removedAt),
        isNull(schema.ranks.archivedAt),
        or(isNull(schema.ranks.departmentId), isNotNull(schema.memberDepartmentAssignments.id))
      )
    );
}

/** The departments a permission reaches: every one ("all"), or those where a rank gives it. */
export function departmentsWith(subject: PermissionSubject, key: PermissionKey): "all" | string[] {
  if (hasCommunityPermission(subject, key)) return "all";
  if (!canAccessCommunity(subject)) return [];
  return (subject.permissions ?? []).flatMap((permission) =>
    permission.key === key && permission.departmentId ? [permission.departmentId] : []
  );
}

/** What anyone who can see a member may know: no staff notes, warnings, or history. */
export function memberIdentity(membership: typeof schema.communityMemberships.$inferSelect) {
  return {
    id: membership.id,
    accountId: membership.accountId,
    slug: membership.slug,
    status: membership.status,
    displayName: membership.displayName,
    robloxUserId: membership.robloxUserId,
    robloxUsername: membership.robloxUsername,
    joinedAt: membership.joinedAt
  };
}

/**
 * Resolve a membership's permission picture from its ranks. Every member carries
 * the community's implicit "Everyone" baseline; on top of that, each assigned rank
 * grants its permissions scoped to the rank (department ranks → that department;
 * community ranks → community-wide). An Administrator rank grants every permission
 * its scope allows. Also reports whether the member holds a community-wide admin
 * rank, which (with ownership) gates "view as role". Shared by all platform routes.
 */
async function loadMembershipPermissions(membershipId: string) {
  const [rankRows, everyoneRank] = await Promise.all([
    loadActiveRanks(db, [membershipId]),
    db.query.ranks.findFirst({
      where: and(eq(schema.ranks.systemKey, "everyone"), isNull(schema.ranks.archivedAt))
    })
  ]);

  // Implicit baseline: every member carries the community's "Everyone" rank.
  const baseline: PermissionAssignment[] = [];
  for (const key of everyoneRank?.permissions ?? []) {
    if (canRankGrant(key, "community")) {
      baseline.push({ key: key as PermissionKey, scope: "community", departmentId: null });
    }
  }

  const assignments: PermissionAssignment[] = [...baseline];
  let hasCommunityAdminRank = false;
  for (const rank of rankRows) {
    if (!rank.departmentId && rank.isAdmin) {
      hasCommunityAdminRank = true;
    }
    assignments.push(...rankAssignments(rank));
  }

  return { baseline, assignments, hasCommunityAdminRank };
}
