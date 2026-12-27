import { randomBytes } from "node:crypto";
import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";

import { getCommunityAccess, requireCommunity, type CommunityAccess } from "../lib/access";
import { accessChanged } from "../lib/access-changed";
import { writeAudit } from "../lib/audit";
import { requireRequestContext } from "../lib/context";
import { notifyMemberEvent } from "../lib/discord-notify";
import { triggerMemberSync } from "../lib/discord-sync";
import { ApiError, blocked, conflict, forbidden, notFound, validationError } from "../lib/errors";
import { addMember, assertCanPlace, placeMember, type Placement } from "../lib/membership";
import { isUuid, optionalNullableString, optionalUuid, parseObject } from "../lib/parse";
import { lookupRobloxIds } from "../lib/roblox";

type Account = typeof schema.platformAccounts.$inferSelect;
type JoinLink = typeof schema.joinLinks.$inferSelect;

/** Roblox answers for this many usernames at once. */
const MAX_USERNAMES = 100;
const MAX_LINK_DAYS = 365;
const LINK_BROKEN = "This link doesn't work any more. Ask for a new one.";

/** How people get in without applying: added by name, by link, or because it's open to all. */
export async function registerJoinRoutes(app: FastifyInstance) {
  app.post("/v1/members/add", async (request) => {
    const { access } = await requireMemberManager(request);
    const { usernames, notes, placement } = parseAddBody(request.body);
    await assertCanPlace(db, access, placement);

    const found = await findPeople(usernames);
    const added: { membershipId: string; name: string }[] = [];
    const pending: string[] = [];
    const problems: { robloxUsername: string; message: string }[] = [];

    for (const username of usernames) {
      const person = found.get(username.toLowerCase());
      try {
        if (person?.account) {
          const membership = await addPerson(access, person.account, placement, notes);
          added.push({ membershipId: membership.id, name: person.account.displayName });
        } else if (person?.robloxUserId) {
          await inviteLater(access, person.robloxUserId, person.name, placement, notes);
          pending.push(person.name);
        } else {
          problems.push({
            robloxUsername: username,
            message: person ? "Roblox didn't answer. Try again in a moment." : "No Roblox account has this name."
          });
        }
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        problems.push({ robloxUsername: username, message: error.message });
      }
    }

    if (added.length > 0) await accessChanged("member.invited", request.log);
    for (const { membershipId, name } of added) {
      announce(access.community, membershipId, name, access.membership.accountId, "member.invited", request.log);
    }
    return { added, pending, problems };
  });

  app.get("/v1/pending-members", async (request) => {
    await requireMemberManager(request);
    const rows = await db
      .select({
        person: schema.pendingMembers,
        ...placementColumns,
        invitedBy: schema.platformAccounts.displayName
      })
      .from(schema.pendingMembers)
      .innerJoin(
        schema.platformAccounts,
        eq(schema.pendingMembers.invitedByAccountId, schema.platformAccounts.id)
      )
      .leftJoin(schema.departments, eq(schema.pendingMembers.departmentId, schema.departments.id))
      .leftJoin(schema.ranks, eq(schema.pendingMembers.rankId, schema.ranks.id))
      .orderBy(desc(schema.pendingMembers.createdAt));

    const works = authorityCheck();
    return {
      members: await Promise.all(
        rows.map(async ({ person, department, rank, invitedBy }) => ({
          id: person.id,
          robloxUsername: person.robloxUsername,
          robloxUserId: person.robloxUserId,
          createdAt: person.createdAt,
          department,
          rank,
          invitedBy,
          works: await works(person.invitedByAccountId, person)
        }))
      )
    };
  });

  app.delete(
    "/v1/pending-members/:id",
    async (request: FastifyRequest<{ Params: { id: string } }>) => {
      const { context } = await requireMemberManager(request);
      const { id } = request.params;
      await db.transaction(async (tx) => {
        const [removed] = isUuid(id)
          ? await tx.delete(schema.pendingMembers).where(eq(schema.pendingMembers.id, id)).returning()
          : [];
        if (!removed) throw notFound("Invitation was not found");
        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "member",
          action: "member.invite_cancelled",
          objectType: "pending_member",
          objectId: removed.id,
          metadata: { name: removed.robloxUsername }
        });
      });
      return { ok: true };
    }
  );

  app.get("/v1/join-links", async (request) => {
    await requireMemberManager(request);
    const rows = await db
      .select({
        link: schema.joinLinks,
        ...placementColumns,
        createdBy: schema.platformAccounts.displayName
      })
      .from(schema.joinLinks)
      .innerJoin(
        schema.platformAccounts,
        eq(schema.joinLinks.createdByAccountId, schema.platformAccounts.id)
      )
      .leftJoin(schema.departments, eq(schema.joinLinks.departmentId, schema.departments.id))
      .leftJoin(schema.ranks, eq(schema.joinLinks.rankId, schema.ranks.id))
      .where(isNull(schema.joinLinks.revokedAt))
      .orderBy(desc(schema.joinLinks.createdAt));

    const works = authorityCheck();
    return {
      links: await Promise.all(
        rows.map(async ({ link, department, rank, createdBy }) => ({
          id: link.id,
          code: link.code,
          maxUses: link.maxUses,
          uses: link.uses,
          expiresAt: link.expiresAt,
          createdAt: link.createdAt,
          department,
          rank,
          createdBy,
          works: isUsable(link) && (await works(link.createdByAccountId, link))
        }))
      )
    };
  });

  app.post("/v1/join-links", async (request) => {
    const { context, access } = await requireMemberManager(request);
    const body = parseObject(request.body);
    const placement = parsePlacement(body);
    const maxUses = optionalCount(body.maxUses, "maxUses", 10_000);
    const days = optionalCount(body.expiresInDays, "expiresInDays", MAX_LINK_DAYS);

    const link = await db.transaction(async (tx) => {
      await assertCanPlace(tx, access, placement);
      const [created] = await tx
        .insert(schema.joinLinks)
        .values({
          ...placement,
          code: randomBytes(9).toString("base64url"),
          maxUses,
          expiresAt: days === null ? null : new Date(Date.now() + days * 86_400_000),
          createdByAccountId: context.account.id
        })
        .returning();
      await writeAudit(tx, {
        actorAccountId: context.account.id,
        area: "member",
        action: "join_link.created",
        objectType: "join_link",
        objectId: created.id,
        metadata: { ...placement, maxUses, expiresAt: created.expiresAt }
      });
      return created;
    });
    return { link: { id: link.id, code: link.code } };
  });

  app.delete(
    "/v1/join-links/:id",
    async (request: FastifyRequest<{ Params: { id: string } }>) => {
      const { context } = await requireMemberManager(request);
      const { id } = request.params;
      await db.transaction(async (tx) => {
        const [link] = isUuid(id)
          ? await tx
              .update(schema.joinLinks)
              .set({ revokedAt: new Date() })
              .where(and(eq(schema.joinLinks.id, id), isNull(schema.joinLinks.revokedAt)))
              .returning()
          : [];
        if (!link) throw notFound("Join link was not found");
        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "member",
          action: "join_link.revoked",
          objectType: "join_link",
          objectId: link.id
        });
      });
      return { ok: true };
    }
  );

  /** What a link is for, so people see where they'd end up before they join. */
  app.get("/v1/join/:code", async (request: FastifyRequest<{ Params: { code: string } }>) => {
    const context = await requireRequestContext(request);
    const community = await requireCommunity();
    const link = await findUsableLink(request.params.code);
    if (!(await authorityCheck()(link.createdByAccountId, link))) throw blocked(LINK_BROKEN);

    const [membership, [placement]] = await Promise.all([
      db.query.communityMemberships.findFirst({
        where: eq(schema.communityMemberships.accountId, context.account.id)
      }),
      db
        .select(placementColumns)
        .from(schema.joinLinks)
        .leftJoin(schema.departments, eq(schema.joinLinks.departmentId, schema.departments.id))
        .leftJoin(schema.ranks, eq(schema.joinLinks.rankId, schema.ranks.id))
        .where(eq(schema.joinLinks.id, link.id))
    ]);
    return {
      community: {
        name: community.name,
        description: community.description,
        logoUrl: community.logoUrl,
        bannerUrl: community.bannerUrl
      },
      ...placement,
      membershipStatus: membership?.status ?? null
    };
  });

  app.post("/v1/join", async (request) => {
    const context = await requireRequestContext(request);
    const community = await requireCommunity();
    const code = optionalNullableString(parseObject(request.body ?? {}).code, "code", 64);

    const link = code ? await findUsableLink(code) : null;
    const creator = link && (await accessOf(link.createdByAccountId));
    if (link && !creator) throw blocked(LINK_BROKEN);
    if (!link && community.accessMode !== "public") {
      throw forbidden("This community isn't open to join");
    }

    const membership = await db.transaction(async (tx) => {
      const status = await membershipStatus(tx, context.account);
      if (status === "active") throw conflict("You're already a member of this community");
      if (status) throw blocked("You can't join this community");
      if (link && creator) {
        await assertStillAllowed(tx, creator, link);
        await useLink(tx, link.id);
      }
      const created = await addMember(tx, context.account, {
        actorAccountId: context.account.id,
        action: "member.joined",
        metadata: link ? { joinLinkId: link.id } : { accessMode: community.accessMode }
      });
      if (link && creator) await placeMember(tx, creator, created.id, link);
      return created;
    });

    await accessChanged("member.joined", request.log);
    const { id, displayName } = context.account;
    announce(community, membership.id, displayName, id, "member.joined", request.log);
    return { member: { id: membership.id, slug: membership.slug, status: membership.status } };
  });
}

/**
 * Turn an invitation into a membership when the person it's for signs in. An invitation
 * whose sender may no longer add people stays put, where staff can see that it's stuck.
 */
export async function claimInvitation(account: Account, log: FastifyBaseLogger) {
  if (!account.robloxUserId) return;
  const invitation = await db.query.pendingMembers.findFirst({
    where: eq(schema.pendingMembers.robloxUserId, account.robloxUserId)
  });
  const inviter = invitation && (await accessOf(invitation.invitedByAccountId));
  if (!invitation || !inviter) return;

  try {
    const membership = await addPerson(inviter, account, invitation, invitation.notes);
    await accessChanged("member.invited", log);
    const { accountId } = inviter.membership;
    announce(inviter.community, membership.id, account.displayName, accountId, "member.invited", log);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    log.warn({ invitationId: invitation.id, reason: error.message }, "couldn't use an invitation");
  }
}

const placementColumns = {
  department: {
    id: schema.departments.id,
    slug: schema.departments.slug,
    name: schema.departments.name,
    shortName: schema.departments.shortName,
    color: schema.departments.color,
    iconUrl: schema.departments.iconUrl
  },
  rank: { id: schema.ranks.id, name: schema.ranks.name, iconUrl: schema.ranks.iconUrl }
};

async function requireMemberManager(request: FastifyRequest) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  if (!hasCommunityPermission(access.subject, "cms.members.manage")) throw forbidden();
  return { context, access };
}

/** What someone may do right now, or null when they're no longer an active member. */
async function accessOf(accountId: string): Promise<CommunityAccess | null> {
  const account = await db.query.platformAccounts.findFirst({
    where: eq(schema.platformAccounts.id, accountId)
  });
  if (!account) return null;
  try {
    return await getCommunityAccess({ account, isMutating: true });
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

/** Checks many links or invitations while loading each creator once. */
function authorityCheck() {
  const loaded = new Map<string, Promise<CommunityAccess | null>>();
  return async (accountId: string, placement: Placement) => {
    if (!loaded.has(accountId)) loaded.set(accountId, accessOf(accountId));
    const access = await loaded.get(accountId);
    if (!access) return false;
    try {
      await assertCanPlace(db, access, placement);
      return true;
    } catch (error) {
      if (error instanceof ApiError) return false;
      throw error;
    }
  };
}

async function assertStillAllowed(tx: DbExecutor, creator: CommunityAccess, link: JoinLink) {
  try {
    await assertCanPlace(tx, creator, link);
  } catch (error) {
    throw error instanceof ApiError ? blocked(LINK_BROKEN) : error;
  }
}

function isUsable({ revokedAt, expiresAt, maxUses, uses }: JoinLink) {
  return (
    revokedAt === null &&
    (expiresAt === null || expiresAt > new Date()) &&
    (maxUses === null || uses < maxUses)
  );
}

async function findUsableLink(code: string) {
  const link = await db.query.joinLinks.findFirst({ where: eq(schema.joinLinks.code, code) });
  if (!link || !isUsable(link)) throw blocked(LINK_BROKEN);
  return link;
}

/** Count one use, unless the last one went to somebody else in the meantime. */
async function useLink(tx: DbExecutor, id: string) {
  const [used] = await tx
    .update(schema.joinLinks)
    .set({ uses: sql`${schema.joinLinks.uses} + 1` })
    .where(
      and(
        eq(schema.joinLinks.id, id),
        isNull(schema.joinLinks.revokedAt),
        or(isNull(schema.joinLinks.expiresAt), gt(schema.joinLinks.expiresAt, new Date())),
        or(isNull(schema.joinLinks.maxUses), lt(schema.joinLinks.uses, schema.joinLinks.maxUses))
      )
    )
    .returning();
  if (!used) throw blocked(LINK_BROKEN);
}

async function membershipStatus(tx: DbExecutor, account: Account) {
  const existing = await tx.query.communityMemberships.findFirst({
    where: eq(schema.communityMemberships.accountId, account.id)
  });
  return existing?.status;
}

function addPerson(
  access: CommunityAccess,
  account: Account,
  placement: Placement,
  notes: string | null
) {
  return db.transaction(async (tx) => {
    const status = await membershipStatus(tx, account);
    if (status === "active") throw conflict("Already a member.");
    if (status) throw blocked(`Already ${status}. Bring them back from their member page.`);
    await assertCanPlace(tx, access, placement);
    const membership = await addMember(tx, account, {
      actorAccountId: access.membership.accountId,
      action: "member.invited",
      notes,
      metadata: { targetAccountId: account.id }
    });
    await placeMember(tx, access, membership.id, placement);
    return membership;
  });
}

/** Keep an invitation for someone without an account here. Adding them again replaces it. */
async function inviteLater(
  access: CommunityAccess,
  robloxUserId: string,
  robloxUsername: string,
  { departmentId, rankId }: Placement,
  notes: string | null
) {
  const values = {
    robloxUsername,
    departmentId,
    rankId,
    notes,
    invitedByAccountId: access.membership.accountId
  };
  await db.transaction(async (tx) => {
    const [invitation] = await tx
      .insert(schema.pendingMembers)
      .values({ robloxUserId, ...values })
      .onConflictDoUpdate({ target: schema.pendingMembers.robloxUserId, set: values })
      .returning();
    await writeAudit(tx, {
      actorAccountId: access.membership.accountId,
      area: "member",
      action: "member.invited",
      objectType: "pending_member",
      objectId: invitation.id,
      metadata: { name: robloxUsername, departmentId, rankId }
    });
  });
}

interface Person {
  name: string;
  account?: Account;
  /** Missing when Roblox couldn't be asked. */
  robloxUserId?: string;
}

/** Who each username belongs to, by lowercase name. Names nobody has are left out. */
async function findPeople(usernames: string[]) {
  const people = new Map<string, Person>();
  const accounts = await db
    .select()
    .from(schema.platformAccounts)
    // Not ILIKE: `_` is common in Roblox names, and there it matches any character.
    .where(
      inArray(
        sql`lower(${schema.platformAccounts.robloxUsername})`,
        usernames.map((name) => name.toLowerCase())
      )
    );
  for (const account of accounts) {
    people.set(account.robloxUsername!.toLowerCase(), { name: account.robloxUsername!, account });
  }

  const unknown = usernames.filter((name) => !people.has(name.toLowerCase()));
  if (unknown.length === 0) return people;
  const users = await lookupRobloxIds(unknown);
  if (!users) {
    for (const name of unknown) people.set(name.toLowerCase(), { name });
    return people;
  }

  // They may have signed in here under a name they've since changed.
  const renamed = await db.query.platformAccounts.findMany({
    where: inArray(
      schema.platformAccounts.robloxUserId,
      users.map((user) => user.id)
    )
  });
  for (const user of users) {
    people.set(user.requested.toLowerCase(), {
      name: user.name,
      robloxUserId: user.id,
      account: renamed.find((account) => account.robloxUserId === user.id)
    });
  }
  return people;
}

/** Tell Discord about a new member: their roles, and a line in the staff log. */
function announce(
  community: { name: string },
  membershipId: string,
  memberName: string,
  actorAccountId: string,
  action: "member.invited" | "member.joined",
  log: FastifyBaseLogger
) {
  triggerMemberSync(membershipId, log);
  notifyMemberEvent(community, { action, memberName, actorAccountId }, log);
}

function parsePlacement(body: Record<string, unknown>): Placement {
  const departmentId = optionalUuid(body.departmentId, "departmentId") ?? null;
  const rankId = optionalUuid(body.rankId, "rankId") ?? null;
  if (rankId && !departmentId) throw validationError("Choose the rank's department too");
  return { departmentId, rankId };
}

function parseAddBody(value: unknown) {
  const body = parseObject(value);
  if (!Array.isArray(body.robloxUsernames)) {
    throw validationError("robloxUsernames must be a list of names");
  }
  const byName = new Map<string, string>();
  for (const entry of body.robloxUsernames) {
    const name = typeof entry === "string" ? entry.trim().replace(/^@/, "") : "";
    if (!name) continue;
    if (!/^\w{3,20}$/.test(name)) throw validationError(`"${name.slice(0, 40)}" isn't a Roblox username`);
    byName.set(name.toLowerCase(), name);
  }
  if (byName.size === 0) throw validationError("Add at least one Roblox username");
  if (byName.size > MAX_USERNAMES) {
    throw validationError(`Add up to ${MAX_USERNAMES} people at a time`);
  }
  return {
    usernames: [...byName.values()],
    notes: optionalNullableString(body.notes, "notes", 5000) ?? null,
    placement: parsePlacement(body)
  };
}

function optionalCount(value: unknown, field: string, max: number) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    throw validationError(`${field} must be a whole number from 1 to ${max}`);
  }
  return value;
}
