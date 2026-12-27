import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import { hasCommunityPermission } from "@open8/permissions";
import {
  radioTransmitModes,
  type AuditActionType,
  type RadioChannelAccessSubject,
  type RadioTransmitMode
} from "@open8/types";

import { getCommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { forbidden, notFound, validationError } from "../lib/errors";
import {
  isUuid,
  optionalBoolean,
  optionalNullableString,
  optionalUuid,
  parseObject,
  requiredString,
  requireUuid
} from "../lib/parse";
import { uniqueSlug } from "../lib/slug";
import { requireRequestContext } from "../lib/context";
import { enforceChannelAccess } from "../lib/radio-enforce";
import {
  isRadioMuted,
  loadMemberAccessFacts,
  radioStaffFlags,
  resolveChannelCapability,
  type AccessRuleLike
} from "../lib/radio-access";
import { broadcastRadioAccessChanged } from "../lib/radio-realtime";

interface CategoryParams {
  categoryId: string;
}
interface ChannelParams {
  channelId: string;
}

export async function registerRadioRoutes(app: FastifyInstance) {
  // --- Channel-list read (for radio.access holders) -----------------------

  /**
   * The member's Radio tree: categories plus every channel they may see, each with
   * their own server-resolved join/speak capability. Managers additionally receive
   * each channel's access rules (the in-app editor reads them). Gated by
   * `radio.access` or any radio staff permission.
   */
  app.get(
    "/v1/radio/channels",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const staff = radioStaffFlags(access.subject);

      if (!staff.hasAccess && !staff.isManager && !staff.isModerator) {
        throw forbidden("Your ranks in this community don't include Radio access.", {
          reason: "product_access"
        });
      }

      const [facts, mutedByStaff] = await Promise.all([
        loadMemberAccessFacts(access.membership.id),
        isRadioMuted(access.membership.id)
      ]);
      const [categories, channels, rules] = await Promise.all([
        db
          .select()
          .from(schema.radioChannelCategories)
          .orderBy(asc(schema.radioChannelCategories.position)),
        db
          .select()
          .from(schema.radioChannels)
          .where(isNull(schema.radioChannels.archivedAt))
          .orderBy(asc(schema.radioChannels.position)),
        db
          .select()
          .from(schema.radioChannelAccess)
      ]);

      const rulesByChannel = new Map<string, AccessRuleLike[]>();
      for (const rule of rules) {
        const list = rulesByChannel.get(rule.channelId) ?? [];
        list.push(rule);
        rulesByChannel.set(rule.channelId, list);
      }

      const visibleChannels = channels
        .map((channel) => {
          const channelRules = rulesByChannel.get(channel.id) ?? [];
          const capability = resolveChannelCapability(channel, channelRules, facts, staff, {
            mutedByStaff
          });
          if (!capability.visible) {
            return null;
          }
          return {
            ...channel,
            capability,
            // Only managers get the raw rules (the editor); members just get capability.
            accessRules: staff.isManager ? channelRules : undefined
          };
        })
        .filter((channel): channel is NonNullable<typeof channel> => channel !== null);

      return {
        categories,
        channels: visibleChannels,
        viewer: {
          membershipId: access.membership.id,
          canManage: staff.isManager,
          canModerate: staff.isModerator,
          /** Surfaced so the client can say "you're muted" instead of "listen only". */
          mutedByStaff
        }
      };
    }
  );

  // --- Category management (radio.channels.manage) ------------------------

  app.post(
    "/v1/radio/categories",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManage(access);

      const body = parseObject(request.body);
      const name = requiredString(body.name, "name", 1, 80);
      const position =
        optionalPosition(body.position) ?? (await db.$count(schema.radioChannelCategories));

      const [category] = await db
        .insert(schema.radioChannelCategories)
        .values({ name, position })
        .returning();

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "radio",
        action: "radio.channel_updated",
        objectType: "radio_category",
        objectId: category.id,
        metadata: { change: "category_created", category }
      });

      broadcastRadioAccessChanged("category.created");
      return { category };
    }
  );

  app.patch(
    "/v1/radio/categories/:categoryId",
    async (request: FastifyRequest<{ Params: CategoryParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManage(access);

      const current = await ensureCategory(request.params.categoryId);
      const body = parseObject(request.body);
      const values: Partial<typeof schema.radioChannelCategories.$inferInsert> = {};

      const name = optionalNullableString(body.name, "name", 80);
      if (name !== undefined) {
        if (name === null) throw validationError("name is required");
        values.name = name;
      }
      const position = optionalPosition(body.position);
      if (position !== undefined) values.position = position;

      if (Object.keys(values).length === 0) {
        throw validationError("At least one category field must be provided");
      }

      const [category] = await db
        .update(schema.radioChannelCategories)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(schema.radioChannelCategories.id, current.id))
        .returning();

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "radio",
        action: "radio.channel_updated",
        objectType: "radio_category",
        objectId: category.id,
        metadata: { change: "category_updated", previous: current, next: category }
      });

      broadcastRadioAccessChanged("category.updated");
      return { category };
    }
  );

  app.delete(
    "/v1/radio/categories/:categoryId",
    async (request: FastifyRequest<{ Params: CategoryParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManage(access);

      const current = await ensureCategory(request.params.categoryId);
      // Channels fall back to uncategorized via the schema's `set null` FK.
      await db
        .delete(schema.radioChannelCategories)
        .where(eq(schema.radioChannelCategories.id, current.id));

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "radio",
        action: "radio.channel_updated",
        objectType: "radio_category",
        objectId: current.id,
        metadata: { change: "category_deleted", category: current }
      });

      broadcastRadioAccessChanged("category.deleted");
      return { deleted: true };
    }
  );

  // --- Channel management (radio.channels.manage) -------------------------

  app.post(
    "/v1/radio/channels",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManage(access);

      const input = await parseCreateChannelBody(request.body);
      const slug = await uniqueSlug(input.name, (candidate) =>
        channelSlugTaken(db, candidate)
      );

      const channel = await db.transaction(async (tx) => {
        // Enforce "one default channel" before insert (partial unique index backs it up).
        if (input.isDefault) {
          await clearDefaultChannel(tx);
        }
        const [created] = await tx
          .insert(schema.radioChannels)
          .values({
            categoryId: input.categoryId ?? null,
            name: input.name,
            slug,
            description: input.description ?? null,
            position: input.position ?? (await tx.$count(schema.radioChannels)),
            locked: input.locked ?? false,
            transmitMode: input.transmitMode ?? "open",
            userLimit: input.userLimit ?? null,
            isDefault: input.isDefault ?? false,
            createdByAccountId: context.account.id
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "radio",
          action: "radio.channel_created",
          objectType: "radio_channel",
          objectId: created.id,
          metadata: { channel: created }
        });

        return created;
      });

      broadcastRadioAccessChanged("channel.created");
      return { channel };
    }
  );

  app.patch(
    "/v1/radio/channels/:channelId",
    async (request: FastifyRequest<{ Params: ChannelParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManage(access);

      const current = await ensureChannel(request.params.channelId);
      const input = await parseUpdateChannelBody(request.body, current.id);

      if (Object.keys(input.values).length === 0) {
        throw validationError("At least one channel field must be provided");
      }

      const channel = await db.transaction(async (tx) => {
        if (input.values.isDefault === true) {
          await clearDefaultChannel(tx, current.id);
        }
        // Keep the URL slug in step with a renamed channel.
        if (typeof input.values.name === "string" && input.values.name !== current.name) {
          input.values.slug = await uniqueSlug(input.values.name, (candidate) =>
            channelSlugTaken(tx, candidate, current.id)
          );
        }
        const [updated] = await tx
          .update(schema.radioChannels)
          .set({ ...input.values, updatedAt: new Date() })
          .where(eq(schema.radioChannels.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "radio",
          action: "radio.channel_updated",
          objectType: "radio_channel",
          objectId: updated.id,
          metadata: {
            changedFields: input.changedFields,
            previous: pickChannelFields(current, input.changedFields),
            next: pickChannelFields(updated, input.changedFields)
          }
        });

        return updated;
      });

      broadcastRadioAccessChanged("channel.updated");
      return { channel };
    }
  );

  // Move = re-parent to a category and/or reorder. Distinct audit action.
  // `position` is the place among the category's channels, counting from 0.
  app.post(
    "/v1/radio/channels/:channelId/move",
    async (request: FastifyRequest<{ Params: ChannelParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManage(access);

      const current = await ensureChannel(request.params.channelId);
      const body = parseObject(request.body);

      const categoryId =
        body.categoryId === undefined
          ? current.categoryId
          : await parseChannelCategory(body.categoryId);
      const place = optionalPosition(body.position);
      if (body.categoryId === undefined && place === undefined) {
        throw validationError("Provide a categoryId and/or position to move the channel");
      }

      const channel = await db.transaction((tx) =>
        placeChannel(tx, current.id, categoryId, place)
      );

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "radio",
        action: "radio.channel_moved",
        objectType: "radio_channel",
        objectId: channel.id,
        metadata: {
          previous: { categoryId: current.categoryId, position: current.position },
          next: { categoryId: channel.categoryId, position: channel.position }
        }
      });

      broadcastRadioAccessChanged("channel.moved");
      return { channel };
    }
  );

  app.post(
    "/v1/radio/channels/:channelId/lock",
    async (request: FastifyRequest<{ Params: ChannelParams }>) => setLocked(request, true)
  );
  app.post(
    "/v1/radio/channels/:channelId/unlock",
    async (request: FastifyRequest<{ Params: ChannelParams }>) => setLocked(request, false)
  );

  app.delete(
    "/v1/radio/channels/:channelId",
    async (request: FastifyRequest<{ Params: ChannelParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManage(access);

      const current = await ensureChannel(request.params.channelId);
      const [channel] = await db
        .update(schema.radioChannels)
        .set({
          archivedAt: new Date(),
          archivedByAccountId: context.account.id,
          isDefault: false,
          updatedAt: new Date()
        })
        .where(eq(schema.radioChannels.id, current.id))
        .returning();

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "radio",
        action: "radio.channel_deleted",
        objectType: "radio_channel",
        objectId: channel.id,
        metadata: { channel: current }
      });

      // Broadcast + disconnect anyone still connected to the now-deleted channel.
      await enforceChannelAccess(access.community, channel.id, "channel.deleted", request.log);
      return { channel };
    }
  );

  // --- Access-rule management (radio.channels.manage) ---------------------

  /**
   * Replace a channel's full access-rule set. `rules: []` clears them (the channel
   * becomes open to the whole community). Each rule's department/rank subject is
   * validated to belong to this community. Re-enforces access afterward, kicking any
   * connected member who just lost join rights.
   */
  app.put(
    "/v1/radio/channels/:channelId/access",
    async (request: FastifyRequest<{ Params: ChannelParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      requireManage(access);

      const current = await ensureChannel(request.params.channelId);
      const rules = await parseAccessRules(request.body);

      const saved = await db.transaction(async (tx) => {
        await tx
          .delete(schema.radioChannelAccess)
          .where(eq(schema.radioChannelAccess.channelId, current.id));

        const inserted = rules.length
          ? await tx
              .insert(schema.radioChannelAccess)
              .values(
                rules.map((rule) => ({
                  channelId: current.id,
                  subjectType: rule.subjectType,
                  subjectId: rule.subjectId,
                  canJoin: rule.canJoin,
                  canSpeak: rule.canSpeak,
                  priority: rule.priority
                }))
              )
              .returning()
          : [];

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "radio",
          action: "radio.access_changed",
          objectType: "radio_channel",
          objectId: current.id,
          metadata: { rules: inserted }
        });

        return inserted;
      });

      await enforceChannelAccess(access.community, current.id, "channel.access_changed", request.log);
      return { accessRules: saved };
    }
  );
}

// --- shared helpers --------------------------------------------------------

function requireManage(access: Awaited<ReturnType<typeof getCommunityAccess>>) {
  if (!hasCommunityPermission(access.subject, "radio.channels.manage")) {
    throw forbidden();
  }
}

async function setLocked(request: FastifyRequest<{ Params: ChannelParams }>, locked: boolean) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  requireManage(access);

  const current = await ensureChannel(request.params.channelId);
  if (current.locked === locked) {
    return { channel: current };
  }

  const [channel] = await db
    .update(schema.radioChannels)
    .set({ locked, updatedAt: new Date() })
    .where(eq(schema.radioChannels.id, current.id))
    .returning();

  const action: AuditActionType = locked ? "radio.channel_locked" : "radio.channel_unlocked";
  await writeAudit(db, {
    actorAccountId: context.account.id,
    area: "radio",
    action,
    objectType: "radio_channel",
    objectId: channel.id,
    metadata: { locked }
  });

  // Locking kicks non-staff who are still connected; unlocking just refreshes trees.
  if (locked) {
    await enforceChannelAccess(access.community, channel.id, "channel.locked", request.log);
  } else {
    broadcastRadioAccessChanged("channel.unlocked");
  }
  return { channel };
}

async function ensureCategory(categoryId: string) {
  if (!isUuid(categoryId)) {
    throw notFound("Category was not found");
  }
  const category = await db.query.radioChannelCategories.findFirst({
    where: eq(schema.radioChannelCategories.id, categoryId)
  });
  if (!category) {
    throw notFound("Category was not found");
  }
  return category;
}

/** Resolve a channel by UUID or slug, among live (non-archived) rows. */
async function ensureChannel(ref: string) {
  const channel = await db.query.radioChannels.findFirst({
    where: and(
      isUuid(ref) ? eq(schema.radioChannels.id, ref) : eq(schema.radioChannels.slug, ref),
      isNull(schema.radioChannels.archivedAt)
    )
  });
  if (!channel) {
    throw notFound("Channel was not found");
  }
  return channel;
}

async function channelSlugTaken(tx: DbExecutor, slug: string, excludeId?: string) {
  const existing = await tx.query.radioChannels.findFirst({
    where: and(
      eq(schema.radioChannels.slug, slug),
      isNull(schema.radioChannels.archivedAt),
      excludeId ? ne(schema.radioChannels.id, excludeId) : undefined
    )
  });
  return Boolean(existing);
}

/** Clear the community's current default channel so a new default is unique. */
async function clearDefaultChannel(tx: Pick<typeof db, "update">, exceptId?: string) {
  await tx
    .update(schema.radioChannels)
    .set({ isDefault: false, updatedAt: new Date() })
    .where(
      and(
        eq(schema.radioChannels.isDefault, true),
        exceptId ? ne(schema.radioChannels.id, exceptId) : undefined
      )
    );
}

/**
 * Put a channel at a place among a category's channels and number them all from 0. Without a
 * place it goes last, or stays where it was if it's in that category already.
 */
async function placeChannel(
  tx: DbExecutor,
  channelId: string,
  categoryId: string | null,
  place: number | undefined
) {
  // Every channel, in one order, so two people moving channels can't deadlock or both win.
  const all = await tx
    .select()
    .from(schema.radioChannels)
    .where(isNull(schema.radioChannels.archivedAt))
    .orderBy(asc(schema.radioChannels.id))
    .for("update");
  const channel = all.find((entry) => entry.id === channelId);
  if (!channel) throw notFound("Channel was not found");

  const siblings = all
    .filter((entry) => entry.categoryId === categoryId)
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const from = siblings.indexOf(channel);
  const others = siblings.filter((entry) => entry !== channel);
  others.splice(place ?? (from === -1 ? others.length : from), 0, channel);

  let moved = channel;
  for (const [position, entry] of others.entries()) {
    if (entry.position === position && entry.categoryId === categoryId) continue;
    const [saved] = await tx
      .update(schema.radioChannels)
      .set({ position, categoryId, updatedAt: new Date() })
      .where(eq(schema.radioChannels.id, entry.id))
      .returning();
    if (entry === channel) moved = saved;
  }
  return moved;
}

/** Validate a category id belongs to the community; null clears the category. */
async function parseChannelCategory(value: unknown): Promise<string | null> {
  if (value === null) return null;
  const categoryId = optionalUuid(value, "categoryId");
  if (categoryId === undefined) return null;
  await ensureCategory(categoryId);
  return categoryId;
}

function optionalPosition(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw validationError("position must be a non-negative integer");
  }
  return value;
}

function optionalUserLimit(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 1000) {
    throw validationError("userLimit must be an integer between 1 and 1000");
  }
  return value;
}

async function parseCreateChannelBody(body: unknown) {
  const value = parseObject(body);
  return {
    name: requiredString(value.name, "name", 1, 80),
    description: optionalNullableString(value.description, "description", 500),
    categoryId:
      value.categoryId === undefined
        ? undefined
        : await parseChannelCategory(value.categoryId),
    position: optionalPosition(value.position),
    locked: optionalBoolean(value.locked, "locked"),
    transmitMode: optionalTransmitMode(value.transmitMode),
    userLimit: optionalUserLimit(value.userLimit),
    isDefault: optionalBoolean(value.isDefault, "isDefault")
  };
}

function optionalTransmitMode(value: unknown): RadioTransmitMode | undefined {
  if (value === undefined || value === null) return undefined;
  if (!radioTransmitModes.includes(value as RadioTransmitMode)) {
    throw validationError(`transmitMode must be one of: ${radioTransmitModes.join(", ")}`);
  }
  return value as RadioTransmitMode;
}

async function parseUpdateChannelBody(body: unknown, _channelId: string) {
  const value = parseObject(body);
  const values: Partial<typeof schema.radioChannels.$inferInsert> = {};
  const changedFields: string[] = [];

  const name = optionalNullableString(value.name, "name", 80);
  if (name !== undefined) {
    if (name === null) throw validationError("name is required");
    values.name = name;
    changedFields.push("name");
  }
  const description = optionalNullableString(value.description, "description", 500);
  if (description !== undefined) {
    values.description = description;
    changedFields.push("description");
  }
  if (value.userLimit !== undefined) {
    values.userLimit = optionalUserLimit(value.userLimit) ?? null;
    changedFields.push("userLimit");
  }
  const transmitMode = optionalTransmitMode(value.transmitMode);
  if (transmitMode !== undefined) {
    values.transmitMode = transmitMode;
    changedFields.push("transmitMode");
  }
  const isDefault = optionalBoolean(value.isDefault, "isDefault");
  if (isDefault !== undefined) {
    values.isDefault = isDefault;
    changedFields.push("isDefault");
  }

  return { values, changedFields };
}

/**
 * Parse and validate the full access-rule set for a channel. Enforces one rule per
 * subject, that department/rank subjects carry a real in-community id, and that the
 * ids actually belong to the community.
 */
async function parseAccessRules(body: unknown): Promise<
  Array<{
    subjectType: RadioChannelAccessSubject;
    subjectId: string | null;
    canJoin: boolean;
    canSpeak: boolean;
    priority: boolean;
  }>
> {
  const value = parseObject(body);
  if (!Array.isArray(value.rules)) {
    throw validationError("rules must be an array");
  }

  const departmentIds: string[] = [];
  const rankIds: string[] = [];
  const seen = new Set<string>();
  const parsed = value.rules.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw validationError(`rules[${index}] must be an object`);
    }
    const rule = raw as Record<string, unknown>;
    const subjectType = rule.subjectType as RadioChannelAccessSubject;
    if (subjectType !== "everyone" && subjectType !== "department" && subjectType !== "rank") {
      throw validationError(`rules[${index}].subjectType must be everyone, department, or rank`);
    }

    let subjectId: string | null = null;
    if (subjectType === "everyone") {
      if (rule.subjectId != null) {
        throw validationError(`rules[${index}].subjectId must be omitted for everyone`);
      }
    } else {
      subjectId = requireUuid(rule.subjectId, `rules[${index}].subjectId`);
      if (subjectType === "department") departmentIds.push(subjectId);
      else rankIds.push(subjectId);
    }

    const dedupeKey = `${subjectType}:${subjectId ?? ""}`;
    if (seen.has(dedupeKey)) {
      throw validationError(`Duplicate access rule for ${subjectType} ${subjectId ?? ""}`);
    }
    seen.add(dedupeKey);

    const canJoin = optionalBoolean(rule.canJoin, `rules[${index}].canJoin`) ?? true;
    const canSpeak = optionalBoolean(rule.canSpeak, `rules[${index}].canSpeak`) ?? false;
    const priority = optionalBoolean(rule.priority, `rules[${index}].priority`) ?? false;
    if (priority && !canSpeak) {
      throw validationError(`rules[${index}].priority requires a speak grant`);
    }
    // A speak grant implies a join grant — you can't publish to a room you can't enter.
    return { subjectType, subjectId, canJoin: canJoin || canSpeak, canSpeak, priority };
  });

  await Promise.all([
    assertSubjectsInCommunity(departmentIds, "department"),
    assertSubjectsInCommunity(rankIds, "rank")
  ]);

  return parsed;
}

/** Assert every id is a live department/rank in the community, or reject the rule set. */
async function assertSubjectsInCommunity(ids: string[], kind: "department" | "rank") {
  if (ids.length === 0) return;
  const unique = [...new Set(ids)];
  const table = kind === "department" ? schema.departments : schema.ranks;
  const rows = await db
    .select({ id: table.id })
    .from(table)
    .where(and(inArray(table.id, unique), isNull(table.archivedAt)));
  if (rows.length !== unique.length) {
    throw validationError(`One or more ${kind} access-rule subjects don't belong to this community`);
  }
}

function pickChannelFields(
  channel: typeof schema.radioChannels.$inferSelect,
  fields: readonly string[]
) {
  return Object.fromEntries(fields.map((field) => [field, channel[field as keyof typeof channel]]));
}
