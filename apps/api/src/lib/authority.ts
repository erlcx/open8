import { eq } from "drizzle-orm";
import { schema, type DbExecutor } from "@open8/db";
import { isCommunityOwner } from "@open8/permissions";

import { loadActiveRanks, type CommunityAccess } from "./access";
import { forbidden } from "./errors";

type Rank = typeof schema.ranks.$inferSelect;
type Membership = typeof schema.communityMemberships.$inferSelect;
type ManageKey =
  | "cms.members.manage"
  | "cms.ranks.manage"
  | "cms.activity.manage"
  | "cms.warnings.manage";

/** Where members stand. Positions count down: 0 is the top, Infinity is no rank. */
async function loadStandings(
  tx: DbExecutor,
  membershipIds: string[],
  key: ManageKey,
  departmentId: string | null
) {
  const all = await loadActiveRanks(tx, membershipIds);
  return (membershipId: string) => {
    const ranks = all.filter((rank) => rank.membershipId === membershipId);
    const highest = (ladder: string | null) =>
      Math.min(
        Infinity,
        ...ranks.filter((rank) => rank.departmentId === ladder).map((rank) => rank.position)
      );
    return {
      community: highest(null),
      department: departmentId ? highest(departmentId) : Infinity,
      /** Holds a community rank that manages every department, so stands above their ladders. */
      managesEveryDepartment: ranks.some(
        (rank) => !rank.departmentId && (rank.isAdmin || rank.permissions.includes(key))
      )
    };
  };
}

/**
 * Who the caller may act on in one ladder: a department's, or the community's when
 * `departmentId` is null. Everything has to be strictly below them; the owner is above
 * everyone. This comes on top of the permission check, it doesn't replace it.
 */
export async function loadAuthority(
  tx: DbExecutor,
  access: CommunityAccess,
  key: ManageKey,
  departmentId: string | null
) {
  const isOwner = isCommunityOwner(access.subject);
  const ownId = access.membership.id;
  const own = (await loadStandings(tx, [ownId], key, departmentId))(ownId);
  const aboveLadder = isOwner || (departmentId !== null && own.managesEveryDepartment);
  const level = aboveLadder ? -Infinity : departmentId ? own.department : own.community;

  /** Those of these members the caller is above, by id. */
  async function outranked(targets: Pick<Membership, "id" | "accountId">[]) {
    if (isOwner) return new Set(targets.map(({ id }) => id));
    const standingOf = await loadStandings(
      tx,
      targets.map(({ id }) => id),
      key,
      departmentId
    );
    const isBelow = (target: Pick<Membership, "id" | "accountId">) => {
      if (target.accountId === access.community.ownerAccountId) return false;
      const other = standingOf(target.id);
      const asStaff = departmentId === null || own.managesEveryDepartment;
      if (asStaff && own.community < other.community) return true;
      // Department leads answer for their own ladder, but not for community staff in it.
      return !other.managesEveryDepartment && own.department < other.department;
    };
    return new Set(targets.filter(isBelow).map(({ id }) => id));
  }

  return {
    assertAbovePosition(position: number) {
      if (position <= level) {
        throw forbidden("You can only manage ranks below your own.");
      }
    },

    outranked,

    async assertOutranks(target: Pick<Membership, "id" | "accountId">) {
      if ((await outranked([target])).has(target.id)) return;
      throw forbidden("You can't do that to a member at or above your own rank.");
    },

    /**
     * Reordering may only shuffle ranks below the caller. Clients renumber the whole
     * ladder, so this compares the order around the caller's level, not the numbers.
     */
    assertKeepsOrder(ladder: readonly Rank[], positions: ReadonlyMap<string, number>) {
      const next = (rank: Rank) => positions.get(rank.id) ?? rank.position;
      for (const above of ladder.filter((rank) => rank.position <= level)) {
        for (const rank of ladder) {
          if (
            Math.sign(next(above) - next(rank)) !== Math.sign(above.position - rank.position)
          ) {
            throw forbidden("You can only reorder ranks below your own.");
          }
        }
      }
    }
  };
}

/**
 * Lock a member's row, so two decisions about the same person can't overlap. Other rows
 * may still point at it meanwhile, e.g. a unit going on duty.
 */
export async function lockMembership(tx: DbExecutor, membershipId: string) {
  const [membership] = await tx
    .select()
    .from(schema.communityMemberships)
    .where(eq(schema.communityMemberships.id, membershipId))
    .for("no key update");
  return membership;
}
