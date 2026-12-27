import type { FastifyInstance } from "fastify";
import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";
import type { HomeSummary, SetupChecklist } from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { requireRequestContext } from "../lib/context";
import { discordConfigured } from "../lib/env";
import { loadOwnWeek } from "./activity";
import { countWaitingApplications } from "./applications";
import { countWaitingLeave } from "./leave";
import { getMemberDepartments } from "./members";
import { countOwnWarnings, countWaitingAppeals } from "./warnings";

export async function registerHomeRoutes(app: FastifyInstance) {
  /** The caller's own place in the community, and what's waiting for them. */
  app.get("/v1/home", async (request): Promise<HomeSummary> => {
    const context = await requireRequestContext(request);
    const access = await getCommunityAccess(context);
    const { membership } = access;

    const [departments, [staffRank], character, discordConnected, own, applicationsWaiting, leaveWaiting, appealsWaiting, ownWarnings, checklist] = await Promise.all([
      getMemberDepartments([membership.id]),
      db
        .select({ name: schema.ranks.name, iconUrl: schema.ranks.iconUrl })
        .from(schema.memberRankAssignments)
        .innerJoin(schema.ranks, eq(schema.memberRankAssignments.rankId, schema.ranks.id))
        .where(
          and(
            eq(schema.memberRankAssignments.membershipId, membership.id),
            isNull(schema.memberRankAssignments.removedAt),
            isNull(schema.ranks.departmentId),
            isNull(schema.ranks.archivedAt)
          )
        )
        .orderBy(asc(schema.ranks.position))
        .limit(1),
      db.query.characters.findFirst({
        where: and(
          eq(schema.characters.membershipId, membership.id),
          isNull(schema.characters.archivedAt)
        )
      }),
      isDiscordConnected(),
      loadOwnWeek(access),
      countWaitingApplications(access),
      countWaitingLeave(access),
      countWaitingAppeals(access),
      countOwnWarnings(membership.id),
      loadChecklist(access)
    ]);

    return {
      me: {
        membershipId: membership.id,
        slug: membership.slug,
        name: membership.displayName ?? context.account.displayName,
        imageUrl: context.authUser.image ?? null,
        staffRank: staffRank ?? null,
        departments: departments.get(membership.id) ?? [],
        discordUsername: context.account.discordUsername,
        hasCharacter: character !== undefined
      },
      discordConnected,
      ...own,
      applicationsWaiting,
      leaveWaiting,
      appealsWaiting,
      ownWarnings,
      checklist
    };
  });
}

/** Whether the bot is on the community's Discord, so that a linked account gets roles and messages. */
export async function isDiscordConnected() {
  if (!discordConfigured) return false;
  const connection = await db.query.discordConnections.findFirst({
    where: and(
      isNull(schema.discordConnections.archivedAt),
      ne(schema.discordConnections.status, "disconnected")
    )
  });
  return Boolean(connection);
}

/** How far a new site is, from what's actually there. Null for people who don't run it. */
async function loadChecklist({ community, subject }: CommunityAccess): Promise<SetupChecklist | null> {
  if (!hasCommunityPermission(subject, "cms.community.update")) return null;
  if (community.settings.setupChecklistHidden === true) return null;

  const [department, member, discord, game, unit, radio] = await Promise.all([
    db.query.departments.findFirst({ where: isNull(schema.departments.archivedAt) }),
    db.query.communityMemberships.findFirst({
      where: and(
        eq(schema.communityMemberships.status, "active"),
        ne(schema.communityMemberships.accountId, community.ownerAccountId)
      )
    }),
    isDiscordConnected(),
    db.query.gameConnections.findFirst({ where: eq(schema.gameConnections.status, "connected") }),
    db.query.cadUnits.findFirst(),
    db.query.radioConnectionMetadata.findFirst({
      where: eq(schema.radioConnectionMetadata.action, "channel_joined")
    })
  ]);
  return {
    departments: Boolean(department),
    members: Boolean(member),
    discord,
    ...(community.cadEnabled ? { gameServer: Boolean(game), onDuty: Boolean(unit) } : {}),
    ...(community.radioEnabled ? { radio: Boolean(radio) } : {})
  };
}
