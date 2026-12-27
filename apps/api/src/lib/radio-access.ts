import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { holdsPermissionInAnyScope, type PermissionSubject } from "@open8/permissions";
import type { RadioChannelAccessSubject } from "@open8/types";

import { loadMembershipSubject } from "./access";
import { hasOpenPanic } from "./panic";

/**
 * A member's radio-relevant global capabilities, derived from their ranks. `hasAccess`
 * is the base "can participate in Radio at all" gate (`radio.access`); staff flags
 * unlock locked channels and full join/speak everywhere. The owner holds all three
 * (via `holdsPermissionInAnyScope`'s owner short-circuit).
 */
export interface RadioStaffFlags {
  hasAccess: boolean;
  isManager: boolean;
  isModerator: boolean;
}

export function radioStaffFlags(subject: PermissionSubject): RadioStaffFlags {
  return {
    hasAccess: holdsPermissionInAnyScope(subject, "radio.access"),
    isManager: holdsPermissionInAnyScope(subject, "radio.channels.manage"),
    isModerator: holdsPermissionInAnyScope(subject, "radio.members.moderate")
  };
}

/** The departments and ranks a member currently holds — used to match access rules. */
export interface MemberAccessFacts {
  departmentIds: Set<string>;
  rankIds: Set<string>;
}

/** Load a member's active department + rank ids (the subjects access rules target). */
export async function loadMemberAccessFacts(membershipId: string): Promise<MemberAccessFacts> {
  const [departments, ranks] = await Promise.all([
    db
      .select({ departmentId: schema.memberDepartmentAssignments.departmentId })
      .from(schema.memberDepartmentAssignments)
      .where(
        and(
          eq(schema.memberDepartmentAssignments.membershipId, membershipId),
          isNull(schema.memberDepartmentAssignments.removedAt)
        )
      ),
    db
      .select({ rankId: schema.memberRankAssignments.rankId })
      .from(schema.memberRankAssignments)
      .innerJoin(schema.ranks, eq(schema.memberRankAssignments.rankId, schema.ranks.id))
      .where(
        and(
          eq(schema.memberRankAssignments.membershipId, membershipId),
          isNull(schema.memberRankAssignments.removedAt),
          isNull(schema.ranks.archivedAt)
        )
      )
  ]);

  return {
    departmentIds: new Set(departments.map((row) => row.departmentId)),
    rankIds: new Set(ranks.map((row) => row.rankId))
  };
}

/** A channel's shape needed to resolve capability (subset of the channel row). */
export interface ChannelLike {
  locked: boolean;
}

/** A single access rule's shape needed to resolve capability. */
export interface AccessRuleLike {
  subjectType: RadioChannelAccessSubject;
  subjectId: string | null;
  canJoin: boolean;
  canSpeak: boolean;
  priority: boolean;
}

/**
 * The member's resolved capability for one channel. `visible` gates whether the
 * channel appears in the member's tree at all; `canJoin`/`canSpeak` are the media
 * grants stamped into the LiveKit token; `lockedOut` distinguishes "you'd have
 * access but the channel is locked" from a plain denial.
 */
export interface ChannelCapability {
  visible: boolean;
  canJoin: boolean;
  canSpeak: boolean;
  lockedOut: boolean;
  /**
   * Priority speaker in this channel: ducks other speakers on an `open` channel and
   * takes the floor on a `single` one. Granted explicitly by an access rule — staff
   * permissions deliberately do *not* imply it, so "who can override the net" stays a
   * decision someone made rather than a side effect of holding a manage permission.
   */
  priority: boolean;
  /** True when a staff mute is what's blocking speech (distinct from "no grant"). */
  mutedByStaff: boolean;
}

function ruleMatches(rule: AccessRuleLike, facts: MemberAccessFacts): boolean {
  switch (rule.subjectType) {
    case "everyone":
      return true;
    case "department":
      return Boolean(rule.subjectId && facts.departmentIds.has(rule.subjectId));
    case "rank":
      return Boolean(rule.subjectId && facts.rankIds.has(rule.subjectId));
    default:
      return false;
  }
}

/**
 * Resolve a member's join/speak capability for a channel, server-side. The rules:
 *   - Without `radio.access` or a staff permission there is no Radio at all.
 *   - No access rows ⇒ the channel is open to the whole community:
 *     everyone with `radio.access` may join and speak.
 *   - With rows, a matching `canJoin`/`canSpeak` grant is required (speak implies join).
 *   - A member only *sees* a channel they could join/speak, or any channel if they're
 *     staff (manage/moderate see everything).
 *   - Locked channels are joinable only by staff who can moderate or manage radio;
 *     for everyone else the channel stays visible but `canJoin` is false (`lockedOut`).
 *   - Staff (manage/moderate) and the owner get full join+speak everywhere.
 *   - A staff mute (`radio_member_mutes`) removes speech from every channel. It is
 *     applied here, not by muting a live track, so rejoining or channel-hopping can't
 *     shake it off — the token simply mints without publish rights.
 *   - Priority speaker comes from a matching access rule that also grants speech, or from
 *     having an open panic alert.
 */
export function resolveChannelCapability(
  channel: ChannelLike,
  rules: AccessRuleLike[],
  facts: MemberAccessFacts,
  staff: RadioStaffFlags,
  options: { mutedByStaff?: boolean; inPanic?: boolean } = {}
): ChannelCapability {
  const isStaff = staff.isManager || staff.isModerator;
  const mutedByStaff = Boolean(options.mutedByStaff);

  let potentialJoin: boolean;
  let potentialSpeak: boolean;
  let potentialPriority = false;
  if (!isStaff && !staff.hasAccess) {
    potentialJoin = false;
    potentialSpeak = false;
  } else if (rules.length === 0) {
    potentialJoin = true;
    potentialSpeak = true;
  } else {
    potentialJoin = false;
    potentialSpeak = false;
    for (const rule of rules) {
      if (!ruleMatches(rule, facts)) continue;
      if (rule.canJoin) potentialJoin = true;
      if (rule.canSpeak) {
        potentialSpeak = true;
        potentialJoin = true; // speaking requires joining
        if (rule.priority) potentialPriority = true;
      }
    }
  }

  // Staff see and fully use every channel, locked or not.
  if (isStaff) {
    potentialJoin = true;
    potentialSpeak = true;
  }

  const visible = isStaff || potentialJoin || potentialSpeak;
  if (!visible) {
    return {
      visible: false,
      canJoin: false,
      canSpeak: false,
      lockedOut: false,
      priority: false,
      mutedByStaff
    };
  }

  const lockedOut = channel.locked && !isStaff;
  const canJoin = isStaff || (!channel.locked && potentialJoin);
  const canSpeak = canJoin && (isStaff || potentialSpeak) && !mutedByStaff;

  return { visible, canJoin, canSpeak, lockedOut, priority: canSpeak && (potentialPriority || Boolean(options.inPanic)), mutedByStaff };
}

export async function loadChannelRules(channelId: string): Promise<AccessRuleLike[]> {
  return db
    .select()
    .from(schema.radioChannelAccess)
    .where(eq(schema.radioChannelAccess.channelId, channelId));
}

/** What a member may do in a channel right now, for when they aren't the one asking. */
export async function loadMemberCapability(
  community: typeof schema.community.$inferSelect,
  channel: ChannelLike,
  rules: AccessRuleLike[],
  membershipId: string
): Promise<ChannelCapability> {
  const [subject, facts, mutedByStaff, inPanic] = await Promise.all([
    loadMembershipSubject(community, membershipId),
    loadMemberAccessFacts(membershipId),
    isRadioMuted(membershipId),
    hasOpenPanic(membershipId)
  ]);
  const staff =
    subject && community.radioEnabled
      ? radioStaffFlags(subject)
      : { hasAccess: false, isManager: false, isModerator: false };
  return resolveChannelCapability(channel, rules, facts, staff, { mutedByStaff, inPanic });
}

/** Whether a staff mute is currently on this member (community-scoped, survives rejoin). */
export async function isRadioMuted(membershipId: string): Promise<boolean> {
  const row = await db.query.radioMemberMutes.findFirst({
    where: eq(schema.radioMemberMutes.membershipId, membershipId),
    columns: { id: true }
  });
  return Boolean(row);
}

/** The muted membership ids in a community, for resolving a whole roster at once. */
export async function loadRadioMutedIds(): Promise<Set<string>> {
  const rows = await db
    .select({ membershipId: schema.radioMemberMutes.membershipId })
    .from(schema.radioMemberMutes);
  return new Set(rows.map((row) => row.membershipId));
}
