import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";
import { imageScopes, type ImageScope } from "@open8/types";
import type {
  CadFireEmsConfig,
  CadHistoryConfig,
  CadMapConfig,
  CadOption,
  EncryptedSecret,
  PatientVitals
} from "@open8/types";

/**
 * How a community admits members and whether it's publicly discoverable.
 * `private` = invite only, not discoverable; `application` = discoverable, join
 * by application; `public` = discoverable, anyone joins instantly.
 */
export const communityAccessModeEnum = pgEnum("community_access_mode", [
  "private",
  "application",
  "public"
]);

export const memberStatusEnum = pgEnum("member_status", [
  "active",
  "suspended",
  "removed",
  "banned"
]);

/**
 * Record types the custom-field engine attaches schemas to. The first five are
 * first-class singletons (one schema each, `targetId` null); the last
 * two bind a schema to a specific license type / dataset via `targetId`.
 */
export const recordTypeEnum = pgEnum("record_type", [
  "character",
  "vehicle",
  "citation",
  "warrant",
  "arrest",
  "license_type",
  "dataset",
  "application_form"
]);

export const fieldTypeEnum = pgEnum("field_type", [
  "text",
  "number",
  "money",
  "date",
  "boolean",
  "select",
  "lookup",
  "image"
]);

/**
 * Reference dataset kinds. `penal_code` and `ten_codes` are the two built-in
 * kinds the CAD embeds directly (at most one of each); `custom` datasets
 * are owner-created and unlimited. All contents are owner-populated.
 */
export const datasetKindEnum = pgEnum("dataset_kind", [
  "penal_code",
  "ten_codes",
  "custom"
]);

/** Lifecycle of a license issued to a character. */
export const licenseStatusEnum = pgEnum("license_status", [
  "active",
  "suspended",
  "revoked",
  "expired"
]);

/**
 * Lifecycle of a citation/warrant record — the union of the warrant lifecycle
 * (active/served/expired/voided) and the citation lifecycle (issued/paid/voided);
 * "voided" is shared. Which subset applies to a record type is validated in the
 * routes; arrests carry no status (null).
 */
export const civilianRecordStatusEnum = pgEnum("civilian_record_status", [
  "active",
  "served",
  "expired",
  "voided",
  "issued",
  "paid"
]);

/** Whether an application form recruits into the community or a department. */
export const applicationFormKindEnum = pgEnum("application_form_kind", ["community", "department"]);

/** Whether a form is accepting submissions. */
export const applicationFormStatusEnum = pgEnum("application_form_status", [
  "draft",
  "open",
  "closed"
]);

/** Review pipeline status of a submitted response. */
export const applicationResponseStatusEnum = pgEnum("application_response_status", [
  "submitted",
  "under_review",
  "interview",
  "accepted",
  "denied",
  "withdrawn"
]);

/** Kinds of entry in a response's review thread. */
export const applicationResponseEventTypeEnum = pgEnum("application_response_event_type", [
  "note",
  "status_changed",
  "interview",
  "decision"
]);

/**
 * Who may read a published document — a single audience rule per document:
 * `members` (every active member), `department` (the target department's
 * members), `rank` (members holding one of the listed ranks), or `staff` (only
 * members who can manage documents). Draft documents are always staff-only.
 */
export const documentVisibilityEnum = pgEnum("document_visibility", [
  "members",
  "department",
  "rank",
  "staff"
]);

/** Whether a document is a staff-only draft or visible to its audience. */
export const documentStatusEnum = pgEnum("document_status", ["draft", "published"]);

/**
 * Who may read a published announcement — the same single-audience rule as
 * documents: `members`, `department`, `rank`, or `staff`. Drafts are staff-only.
 */
export const announcementVisibilityEnum = pgEnum("announcement_visibility", [
  "members",
  "department",
  "rank",
  "staff"
]);

/** Whether an announcement is a staff-only draft or visible to its audience. */
export const announcementStatusEnum = pgEnum("announcement_status", ["draft", "published"]);

/**
 * State of a community's Discord connection. `connected` = the bot is in the
 * guild with the permissions it needs; `error` = connected but the last check
 * found a problem (bot removed, missing Manage Roles, etc.); `disconnected` =
 * the owner disconnected.
 */
export const discordConnectionStatusEnum = pgEnum("discord_connection_status", [
  "connected",
  "error",
  "disconnected"
]);

/** Result of a single sync attempt (per-member state and sync-event log). */
export const discordSyncStatusEnum = pgEnum("discord_sync_status", ["ok", "error", "skipped"]);

/** What a Discord role mapping targets: a rank, or a whole department's membership. */
export const discordMappingSubjectEnum = pgEnum("discord_mapping_subject", ["rank", "department"]);

/**
 * For a `rank` mapping, which ranks it covers: `exact` = only that rank;
 * `above` = that rank and every rank senior to it in the same ladder (lower
 * `position`); `below` = that rank and every rank junior to it. Ignored for
 * `department` mappings.
 */
export const discordMappingDirectionEnum = pgEnum("discord_mapping_direction", [
  "exact",
  "above",
  "below"
]);

/**
 * Game data provider for a community's live connection. `erlc` = the ER:LC PRC V2
 * API (first provider); `custom` is reserved for a future Luau SDK pushing the
 * same normalized model from custom games.
 */
export const gameProviderEnum = pgEnum("game_provider", ["erlc", "custom"]);

/**
 * State of a community's game connection. `connected` = the last sync succeeded;
 * `error` = the stored key/server rejected the last call; `disconnected` = the
 * owner disconnected (the stored key is cleared).
 */
export const gameConnectionStatusEnum = pgEnum("game_connection_status", [
  "connected",
  "error",
  "disconnected"
]);

/** Dispatch call lifecycle (mirrors `callStatuses` in `@open8/types`). */
export const leaveStatusEnum = pgEnum("leave_status", [
  "pending",
  "approved",
  "denied",
  "cancelled"
]);

export const callStatusEnum = pgEnum("call_status", [
  "pending",
  "assigned",
  "active",
  "resolved",
  "cancelled"
]);

/** Whether a BOLO targets a person (character) or a vehicle. */
export const boloTypeEnum = pgEnum("bolo_type", ["person", "vehicle"]);

/** Incident-report lifecycle (mirrors `cadIncidentStatuses` in `@open8/types`). */
export const cadIncidentStatusEnum = pgEnum("cad_incident_status", ["draft", "filed"]);

/**
 * What a radio channel access rule targets (mirrors `radioChannelAccessSubjects`
 * in `@open8/types`): `everyone` (a channel-wide grant, `subjectId` null), a whole
 * `department`'s membership, or a single `rank`.
 */
export const radioChannelAccessSubjectEnum = pgEnum("radio_channel_access_subject", [
  "everyone",
  "department",
  "rank"
]);

/**
 * How a radio channel arbitrates two people keying up at once (mirrors
 * `radioTransmitModes` in `@open8/types`): `open` lets anyone talk over anyone,
 * `single` is trunked-radio floor control — one transmission at a time.
 */
export const radioTransmitModeEnum = pgEnum("radio_transmit_mode", ["open", "single"]);

/**
 * Radio connection-metadata actions (mirrors `radioMetadataActionTypes` in
 * `@open8/types`): operational connection-lifecycle events — join/leave, transmit
 * start/stop, connection failures. Never audio or transcripts. Distinct from the
 * audit log, which records staff actions via the `radio.*` `audit_action_type`s.
 */
export const radioMetadataActionEnum = pgEnum("radio_metadata_action", [
  "channel_joined",
  "channel_left",
  "transmit_started",
  "transmit_stopped",
  "connection_failed"
]);

export const auditAreaEnum = pgEnum("audit_area", [
  "auth",
  "community",
  "member",
  "department",
  "rank",
  "cad",
  "discord",
  "integration",
  "record_schema",
  "dataset",
  "record",
  "application",
  "document",
  "announcement",
  "media",
  "radio"
]);

export const auditActionTypeEnum = pgEnum("audit_action_type", [
  "auth.user_mapped",
  "auth.desktop_login_issued",
  "auth.desktop_login_redeemed",
  "community.created",
  "community.updated",
  "community.ownership_transferred",
  "community.archived",
  "member.invited",
  "member.invite_cancelled",
  "member.joined",
  "member.approved",
  "member.suspended",
  "member.removed",
  "member.banned",
  "member.restored",
  "member.notes_updated",
  "leave.requested",
  "leave.approved",
  "leave.denied",
  "leave.cancelled",
  "hours.adjusted",
  "warning.issued",
  "warning.withdrawn",
  "warning.appealed",
  "warning.appeal_accepted",
  "warning.appeal_denied",
  "join_link.created",
  "join_link.revoked",
  "department.created",
  "department.updated",
  "department.archived",
  "rank.created",
  "rank.updated",
  "rank.reordered",
  "cad.settings_changed",
  "discord.connected",
  "discord.disconnected",
  "discord.mapping_changed",
  "discord.account_linked",
  "discord.account_unlinked",
  "discord.resynced",
  "integration.connected",
  "integration.disconnected",
  "integration.key_rotated",
  "integration.command_ran",
  "record_schema.field_created",
  "record_schema.field_updated",
  "record_schema.field_deleted",
  "record_schema.fields_reordered",
  "dataset.created",
  "dataset.updated",
  "dataset.deleted",
  "dataset.entry_created",
  "dataset.entry_updated",
  "dataset.entry_deleted",
  "character.created",
  "character.updated",
  "character.archived",
  "vehicle.created",
  "vehicle.updated",
  "vehicle.archived",
  "vehicle.flagged",
  "vehicle.flag_cleared",
  "vehicle.note_added",
  "vehicle.note_removed",
  "unit.on_duty",
  "unit.status_changed",
  "unit.off_duty",
  "call.created",
  "call.updated",
  "call.status_changed",
  "call.unit_assigned",
  "call.unit_cleared",
  "call.note_added",
  "panic.raised",
  "panic.acknowledged",
  "panic.cleared",
  "call.closed",
  "call.cancelled",
  "bolo.created",
  "bolo.updated",
  "bolo.deactivated",
  "incident.created",
  "incident.updated",
  "incident.filed",
  "incident.archived",
  "incident.patient_note_added",
  "incident.patient_note_removed",
  "incident.rescue_logged",
  "incident.rescue_removed",
  "license_type.created",
  "license_type.updated",
  "license_type.archived",
  "license.issued",
  "license.updated",
  "license.revoked",
  "record.created",
  "record.updated",
  "application.form_created",
  "application.form_updated",
  "application.form_archived",
  "application.submitted",
  "application.status_changed",
  "application.note_added",
  "application.accepted",
  "application.denied",
  "application.withdrawn",
  "document.created",
  "document.updated",
  "document.archived",
  "announcement.created",
  "announcement.updated",
  "announcement.archived",
  "template.applied",
  "media.image_registered",
  "media.image_updated",
  "media.image_archived",
  "radio.channel_created",
  "radio.channel_updated",
  "radio.channel_deleted",
  "radio.channel_moved",
  "radio.channel_locked",
  "radio.channel_unlocked",
  "radio.access_changed",
  "radio.member_moved",
  "radio.member_muted",
  "radio.member_disconnected"
]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
};

/** For tables that hold exactly one row. Pair with a check that `id` is 1. */
const singleRowId = { id: integer("id").primaryKey().default(1) };

const archiveFields = {
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  archivedByAccountId: uuid("archived_by_account_id")
};

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** Avatar URL served to the app. Normally our CDN copy of the Roblox picture. */
  image: text("image"),
  /** The Roblox picture URL last cached into `image`; used to skip re-caching when unchanged. */
  imageSourceUrl: text("image_source_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** SHA-256 of the token in the cookie, so a leaked database can't sign anyone in. */
    tokenHash: text("token_hash").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" })
  },
  (table) => ({
    userIdx: index("session_user_id_idx").on(table.userId)
  })
);

export const platformAccounts = pgTable(
  "platform_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    email: text("email"),
    robloxUserId: text("roblox_user_id"),
    robloxUsername: text("roblox_username"),
    /** Linked Discord identity (via the auth Discord OAuth link flow). Null until the member connects Discord. */
    discordUserId: text("discord_user_id"),
    discordUsername: text("discord_username"),
    ...timestamps
  },
  (table) => ({
    userIdx: uniqueIndex("platform_accounts_user_id_idx").on(table.userId),
    emailIdx: index("platform_accounts_email_idx").on(table.email),
    discordIdx: uniqueIndex("platform_accounts_discord_user_id_idx").on(table.discordUserId)
  })
);

/** The community this site is for. */
export const community = pgTable(
  "community",
  {
    ...singleRowId,
    ownerAccountId: uuid("owner_account_id")
      .notNull()
      .references(() => platformAccounts.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    shortName: text("short_name"),
    description: text("description"),
    logoUrl: text("logo_url"),
    bannerUrl: text("banner_url"),
    /** `#rrggbb`, or null for each product's own colour. */
    accentColor: text("accent_color"),
    /** Whose midnight it is when a day or week of duty hours starts. */
    timezone: text("timezone").notNull().default("UTC"),
    /** The day hours are counted from each week: 0 is Sunday. */
    weekStartsOn: integer("week_starts_on").notNull().default(1),
    /** Staff are told when someone's warnings add up to this. Null for no limit. */
    warningPointLimit: integer("warning_point_limit"),
    discordInviteUrl: text("discord_invite_url"),
    erlcServerCode: text("erlc_server_code"),
    accessMode: communityAccessModeEnum("access_mode").notNull().default("private"),
    /** Whether the community runs these products at all. The CMS is always on. */
    cadEnabled: boolean("cad_enabled").notNull().default(true),
    radioEnabled: boolean("radio_enabled").notNull().default(true),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps
  },
  (table) => ({
    singleRow: check("community_single_row", sql`${table.id} = 1`)
  })
);

export const communityMemberships = pgTable(
  "community_memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => platformAccounts.id, { onDelete: "cascade" }),
    /** URL slug, unique within the community. */
    slug: text("slug").notNull(),
    status: memberStatusEnum("status").notNull().default("active"),
    displayName: text("display_name"),
    robloxUserId: text("roblox_user_id"),
    robloxUsername: text("roblox_username"),
    applicationHistory: jsonb("application_history").$type<Record<string, unknown>[]>().notNull().default([]),
    notes: text("notes"),
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedByAccountId: uuid("removed_by_account_id"),
    ...timestamps
  },
  (table) => ({
    accountIdx: uniqueIndex("community_memberships_account_idx").on(table.accountId),
    slugIdx: uniqueIndex("community_memberships_slug_idx").on(table.slug),
    statusIdx: index("community_memberships_status_idx").on(table.status)
  })
);

export const memberDepartmentAssignments = pgTable(
  "member_department_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => communityMemberships.id, { onDelete: "cascade" }),
    departmentId: uuid("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
    assignedByAccountId: uuid("assigned_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    /** Member's callsign within this department, matching the department's callsignFormat. */
    callsign: text("callsign"),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedByAccountId: uuid("removed_by_account_id")
  },
  (table) => ({
    activeDepartmentIdx: uniqueIndex("member_department_assignments_active_idx")
      .on(table.membershipId, table.departmentId)
      .where(sql`${table.removedAt} is null`),
    activeCallsignIdx: uniqueIndex("member_department_assignments_callsign_idx")
      .on(table.departmentId, table.callsign)
      .where(sql`${table.removedAt} is null and ${table.callsign} is not null`),
    departmentIdx: index("member_department_assignments_department_id_idx").on(table.departmentId)
  })
);

export const memberRankAssignments = pgTable(
  "member_rank_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => communityMemberships.id, { onDelete: "cascade" }),
    rankId: uuid("rank_id")
      .notNull()
      .references(() => ranks.id, { onDelete: "cascade" }),
    assignedByAccountId: uuid("assigned_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedByAccountId: uuid("removed_by_account_id")
  },
  (table) => ({
    activeRankIdx: uniqueIndex("member_rank_assignments_active_idx")
      .on(table.membershipId, table.rankId)
      .where(sql`${table.removedAt} is null`),
    rankIdx: index("member_rank_assignments_rank_id_idx").on(table.rankId)
  })
);

export const memberHistory = pgTable(
  "member_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => communityMemberships.id, { onDelete: "cascade" }),
    actorAccountId: uuid("actor_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    action: auditActionTypeEnum("action").notNull(),
    reason: text("reason"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    membershipCreatedIdx: index("member_history_membership_created_idx").on(
      table.membershipId,
      table.createdAt
    ),
    createdIdx: index("member_history_created_idx").on(table.createdAt)
  })
);

/**
 * A link that lets whoever has it join, straight into a department and rank if it names
 * them. It acts with its creator's authority, so it stops working if they lose that.
 */
export const joinLinks = pgTable(
  "join_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "cascade" }),
    rankId: uuid("rank_id").references(() => ranks.id, { onDelete: "cascade" }),
    /** Null for no limit. */
    maxUses: integer("max_uses"),
    uses: integer("uses").notNull().default(0),
    /** Null for never. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdByAccountId: uuid("created_by_account_id")
      .notNull()
      .references(() => platformAccounts.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    createdIdx: index("join_links_created_idx").on(table.createdAt)
  })
);

/** Someone staff added who has never signed in here. They become a member when they do. */
export const pendingMembers = pgTable("pending_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  robloxUserId: text("roblox_user_id").notNull().unique(),
  robloxUsername: text("roblox_username").notNull(),
  departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
  rankId: uuid("rank_id").references(() => ranks.id, { onDelete: "set null" }),
  notes: text("notes"),
  invitedByAccountId: uuid("invited_by_account_id")
    .notNull()
    .references(() => platformAccounts.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const departments = pgTable(
  "departments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    shortName: text("short_name"),
    /** URL slug, unique within the community. */
    slug: text("slug").notNull(),
    /** Callsign template, e.g. "5L-NNN" where each N is an assignable digit. */
    callsignFormat: text("callsign_format"),
    /** `#rrggbb`: the plate its short name is shown on. */
    color: text("color").notNull(),
    /** Uploaded icon image (CDN URL) for visual identification. */
    iconUrl: text("icon_url"),
    description: text("description"),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    nameIdx: uniqueIndex("departments_name_idx")
      .on(table.name)
      .where(sql`${table.archivedAt} is null`),
    slugIdx: uniqueIndex("departments_slug_idx").on(table.slug)
  })
);

export const ranks = pgTable(
  "ranks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    departmentId: uuid("department_id").references(() => departments.id, {
      onDelete: "cascade"
    }),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    /** Uploaded icon image (CDN URL) — rank insignia for visualization. */
    iconUrl: text("icon_url"),
    /** Permission keys this rank grants to its members, scoped to the department. */
    permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
    /** Administrator rank: grants every permission its scope allows (ignores `permissions`). */
    isAdmin: boolean("is_admin").notNull().default(false),
    /**
     * System community ranks that can't be deleted: "owner" (held by the
     * community owner) and "everyone" (the implicit baseline for every member).
     * Null for normal ranks.
     */
    systemKey: text("system_key"),
    /**
     * On-duty minutes this rank asks for each week: in its department, or in any for a
     * community rank. Null when it asks for none.
     */
    weeklyMinutes: integer("weekly_minutes"),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    departmentPositionIdx: index("ranks_department_position_idx").on(
      table.departmentId,
      table.position
    ),
    // At most one of each system rank.
    systemKeyIdx: uniqueIndex("ranks_system_key_idx")
      .on(table.systemKey)
      .where(sql`${table.systemKey} is not null`)
  })
);

/**
 * What a rank asked for each week and since when, a row for every change, so that past
 * weeks keep being judged by what was asked then. `ranks.weeklyMinutes` is the latest.
 */
export const rankHours = pgTable(
  "rank_hours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    rankId: uuid("rank_id")
      .notNull()
      .references(() => ranks.id, { onDelete: "cascade" }),
    weeklyMinutes: integer("weekly_minutes"),
    since: timestamp("since", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    rankIdx: index("rank_hours_rank_idx").on(table.rankId, table.since)
  })
);

export const recordFieldDefinitions = pgTable(
  "record_field_definitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Which record type this field belongs to. */
    recordType: recordTypeEnum("record_type").notNull(),
    /**
     * For owner-defined record types (license_type, dataset) this is the id of
     * the specific type/dataset the schema belongs to. Null for the first-class
     * singletons (character, vehicle, citation, warrant, arrest).
     */
    targetId: uuid("target_id"),
    /** Stable, immutable key the record-instance values are stored against. */
    key: text("key").notNull(),
    label: text("label").notNull(),
    type: fieldTypeEnum("type").notNull(),
    required: boolean("required").notNull().default(false),
    helpText: text("help_text"),
    /** Type-specific config: select options, money currency, lookup binding, etc. */
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    position: integer("position").notNull().default(0),
    /** Seeded default fields (e.g. built-in dataset cores) that cannot be deleted. */
    system: boolean("system").notNull().default(false),
    ...timestamps
  },
  (table) => ({
    // Keys are unique within a record-type scope. Two partial indexes cover the
    // singleton (null targetId) and owner-defined (set targetId) cases, since
    // Postgres treats NULLs as distinct in a plain unique index.
    singletonKeyIdx: uniqueIndex("record_field_definitions_singleton_key_idx")
      .on(table.recordType, table.key)
      .where(sql`${table.targetId} is null`),
    targetKeyIdx: uniqueIndex("record_field_definitions_target_key_idx")
      .on(table.recordType, table.targetId, table.key)
      .where(sql`${table.targetId} is not null`),
    scopePositionIdx: index("record_field_definitions_scope_position_idx").on(
      table.recordType,
      table.targetId,
      table.position
    )
  })
);

export const datasets = pgTable(
  "datasets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: datasetKindEnum("kind").notNull().default("custom"),
    name: text("name").notNull(),
    /** URL slug, unique within the community. */
    slug: text("slug").notNull(),
    description: text("description"),
    /**
     * Which of the dataset's own fields labels an entry in lookup dropdowns and
     * pickers. Null ⇒ fall back to the entry's first filled field, which is fine
     * for a two-column dataset and useless for a penal code whose first column is
     * a section number.
     */
    labelFieldKey: text("label_field_key"),
    ...timestamps
  },
  (table) => ({
    slugIdx: uniqueIndex("datasets_slug_idx").on(table.slug),
    // At most one dataset per built-in kind; custom is unlimited.
    kindIdx: uniqueIndex("datasets_kind_idx")
      .on(table.kind)
      .where(sql`${table.kind} <> 'custom'`)
  })
);

export const datasetEntries = pgTable(
  "dataset_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    datasetId: uuid("dataset_id")
      .notNull()
      .references(() => datasets.id, { onDelete: "cascade" }),
    /** Field values keyed by the dataset's field-definition keys. */
    values: jsonb("values").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps
  },
  (table) => ({
    datasetCreatedIdx: index("dataset_entries_dataset_created_idx").on(
      table.datasetId,
      table.createdAt
    )
  })
);


export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorAccountId: uuid("actor_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    area: auditAreaEnum("area").notNull(),
    action: auditActionTypeEnum("action").notNull(),
    objectType: text("object_type").notNull(),
    objectId: text("object_id"),
    reason: text("reason"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    createdIdx: index("audit_logs_created_idx").on(table.createdAt),
    actorIdx: index("audit_logs_actor_account_id_idx").on(table.actorAccountId),
    actionIdx: index("audit_logs_action_idx").on(table.action)
  })
);

/**
 * CAD configuration. `modules` is a map of CAD module key → enabled
 * (see `cadModules` in `@open8/types`); a missing key defaults to enabled, so an
 * unconfigured community runs the full CAD. The owner toggles which tools exist at
 * all; who may *use* an enabled module is still governed by ranks/permissions.
 * One row, created on first write.
 */
export const cadSettings = pgTable(
  "cad_settings",
  {
    ...singleRowId,
    modules: jsonb("modules").$type<Record<string, boolean>>().notNull().default({}),
    /** Live-map base image + world→pixel calibration (the Dispatch live map). */
    map: jsonb("map").$type<CadMapConfig>(),
    /** Fire/EMS options (e.g. whether patient care notes are enabled). */
    fireEms: jsonb("fire_ems").$type<CadFireEmsConfig>(),
    /** CAD-history options (owner-set retention read window). */
    history: jsonb("history").$type<CadHistoryConfig>(),
    /** The lists admins edit. Null means the one in `defaultCadLists`. */
    unitStatuses: jsonb("unit_statuses").$type<CadOption[]>(),
    callPriorities: jsonb("call_priorities").$type<CadOption[]>(),
    incidentTypes: jsonb("incident_types").$type<CadOption[]>(),
    ...timestamps
  },
  (table) => ({
    singleRow: check("cad_settings_single_row", sql`${table.id} = 1`)
  })
);

/**
 * A community's connection to a Discord server (guild). A community can link
 * MANY servers (e.g. a main server plus per-department servers). The single
 * platform bot is installed into each guild via OAuth2; we store the guild id and
 * drive role sync with the shared bot token. `settings` holds per-server sync
 * options (e.g. `{ nicknameSync: boolean }`). Role mappings live in
 * `discord_role_mappings`, each scoped to one connection.
 */
export const discordConnections = pgTable(
  "discord_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id").notNull(),
    guildName: text("guild_name"),
    installedByAccountId: uuid("installed_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    status: discordConnectionStatusEnum("status").notNull().default("connected"),
    /** Whether the last check confirmed the bot has the permissions it needs (Manage Roles, hierarchy). */
    botPermissionsOk: boolean("bot_permissions_ok").notNull().default(false),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    lastError: text("last_error"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    guildIdx: uniqueIndex("discord_connections_guild_idx").on(table.guildId)
  })
);

/**
 * One role mapping: a CMS subject (a rank — optionally "and above/below" its
 * ladder — or a whole department's membership) grants a Discord role within a
 * connection (server). A subject can grant several roles, and map into several
 * servers (one row each). `discordRoleName` is a display snapshot.
 */
export const discordRoleMappings = pgTable(
  "discord_role_mappings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => discordConnections.id, { onDelete: "cascade" }),
    subjectType: discordMappingSubjectEnum("subject_type").notNull(),
    /** A rank id (subjectType `rank`) or a department id (subjectType `department`). */
    subjectId: uuid("subject_id").notNull(),
    /** For `rank` subjects: exact / and-above / and-below. `exact` for departments. */
    direction: discordMappingDirectionEnum("direction").notNull().default("exact"),
    discordRoleId: text("discord_role_id").notNull(),
    discordRoleName: text("discord_role_name"),
    ...timestamps
  },
  (table) => ({
    // One row per (subject + direction) → role per server; a subject can grant
    // multiple distinct roles.
    subjectRoleIdx: uniqueIndex("discord_role_mappings_subject_role_idx").on(
      table.connectionId,
      table.subjectType,
      table.subjectId,
      table.direction,
      table.discordRoleId
    ),
    connectionIdx: index("discord_role_mappings_connection_id_idx").on(table.connectionId)
  })
);

/**
 * Per-membership, per-connection Discord sync status, surfaced in the member
 * profile. Records the outcome of the last reconcile and the mapped role ids the
 * bot last applied in that server.
 */
export const discordMemberState = pgTable(
  "discord_member_state",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => discordConnections.id, { onDelete: "cascade" }),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => communityMemberships.id, { onDelete: "cascade" }),
    lastStatus: discordSyncStatusEnum("last_status").notNull().default("skipped"),
    lastError: text("last_error"),
    /** The mapped Discord role ids the bot last applied for this member in this server. */
    syncedRoleIds: jsonb("synced_role_ids").$type<string[]>().notNull().default([]),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    ...timestamps
  },
  (table) => ({
    membershipConnectionIdx: uniqueIndex("discord_member_state_membership_connection_idx").on(
      table.membershipId,
      table.connectionId
    )
  })
);

/**
 * Capped operational log of Discord sync activity (per-member reconciles, full
 * resyncs, connection checks). Backs the "recent sync errors" panel without
 * bloating the staff audit log, which keeps only the high-level discord.* events.
 */
export const discordSyncEvents = pgTable(
  "discord_sync_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id").references(() => discordConnections.id, {
      onDelete: "cascade"
    }),
    membershipId: uuid("membership_id").references(() => communityMemberships.id, {
      onDelete: "set null"
    }),
    /** `member_reconcile` | `community_resync` | `connection`. */
    kind: text("kind").notNull(),
    status: discordSyncStatusEnum("status").notNull(),
    detail: text("detail"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    createdIdx: index("discord_sync_events_created_idx").on(table.createdAt)
  })
);

/**
 * The connection to a live game server. One row per provider (an ER:LC private
 * server has a single server key). The `credentials`
 * blob is the AES-256-GCM-encrypted ER:LC server key — written by the API as
 * ciphertext returned from `apps/integrations` and decrypted only there for
 * outbound calls; it is never returned to the client. This is DISTINCT from
 * `community.erlcServerCode` (the public join code). Sync-health columns
 * (`status`, `lastSyncedAt`, `lastError`) are maintained by the integrations
 * poller; config columns by the API.
 */
export const gameConnections = pgTable(
  "game_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: gameProviderEnum("provider").notNull().default("erlc"),
    status: gameConnectionStatusEnum("status").notNull().default("disconnected"),
    /** Encrypted server key (AES-256-GCM). Null until a key is set / after disconnect. */
    credentials: jsonb("credentials").$type<EncryptedSecret | null>(),
    /** Masked, non-secret hint for the UI (e.g. "…3f9a"). */
    keyHint: text("key_hint"),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    connectedByAccountId: uuid("connected_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    lastError: text("last_error"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    /** When the game last told us about an event, and when we last read a chat command in one. */
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    lastCommandAt: timestamp("last_command_at", { withTimezone: true }),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    providerIdx: uniqueIndex("game_connections_provider_idx").on(table.provider)
  })
);

/**
 * In-character people. A community member owns one or more characters, each the
 * root of the in-character data (vehicles, licenses, records). Fixed core:
 * owning member, display name, ID photo; everything else is owner-defined custom
 * fields stored in `values` against the `character` record-type schema.
 */
export const characters = pgTable(
  "characters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The member who owns this character. */
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => communityMemberships.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    /** Uploaded ID photo (CDN URL). */
    idPhotoUrl: text("id_photo_url"),
    /** Custom field values keyed by the character schema's field-definition keys. */
    values: jsonb("values").$type<Record<string, unknown>>().notNull().default({}),
    createdByAccountId: uuid("created_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    membershipIdx: index("characters_membership_id_idx").on(table.membershipId)
  })
);

/**
 * Vehicles owned by a character. Fixed core: owning character + plate (unique
 * among live vehicles); everything else is owner-defined custom
 * fields stored against the `vehicle` record-type schema.
 */
export const vehicles = pgTable(
  "vehicles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    plate: text("plate").notNull(),
    values: jsonb("values").$type<Record<string, unknown>>().notNull().default({}),
    createdByAccountId: uuid("created_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    plateIdx: uniqueIndex("vehicles_plate_idx")
      .on(table.plate)
      .where(sql`${table.archivedAt} is null`),
    characterIdx: index("vehicles_character_id_idx").on(table.characterId)
  })
);

/**
 * Law-enforcement operational state on a vehicle (CAD-only; the CMS registry is
 * unaware of these). A flag is a free-label marker (e.g. "stolen") with an
 * optional reason that an officer raises and later clears — both attributed. The
 * registry row itself is never mutated; flags layer on top.
 */
export const vehicleFlags = pgTable(
  "vehicle_flags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade" }),
    /** Free-label marker, e.g. "stolen", "BOLO", "uninsured". */
    label: text("label").notNull(),
    reason: text("reason"),
    active: boolean("active").notNull().default(true),
    raisedByAccountId: uuid("raised_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    clearedAt: timestamp("cleared_at", { withTimezone: true }),
    clearedByAccountId: uuid("cleared_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps
  },
  (table) => ({
    vehicleIdx: index("vehicle_flags_vehicle_id_idx").on(table.vehicleId)
  })
);

/**
 * Officer notes on a vehicle (CAD-only). Free-text annotations attributed to the
 * authoring officer; soft-archived so removals keep an audit trail.
 */
export const vehicleNotes = pgTable(
  "vehicle_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    authorAccountId: uuid("author_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    vehicleIdx: index("vehicle_notes_vehicle_id_idx").on(table.vehicleId)
  })
);

/**
 * A dispatch call — CAD-authoritative. Dispatch creates and owns calls; an in-game
 * 911 (`EmergencyCalls`) only *suggests* one, and converting it copies
 * number/description/position as editable starting values, recording `externalRef`
 * so the same in-game call isn't converted twice. `callNumber` is
 * sequential, computed (max+1) on create. Assigned units are `cadUnits` rows whose
 * `assignedCallId` points here.
 */
export const cadCalls = pgTable(
  "cad_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    callNumber: integer("call_number").notNull(),
    type: text("type").notNull(),
    /** Key of an entry in `cadSettings.callPriorities`. */
    priority: text("priority").notNull(),
    description: text("description").notNull(),
    location: text("location"),
    postal: text("postal"),
    /** The vehicle the call is about, so its record and BOLOs can be shown with it. */
    plate: text("plate"),
    status: callStatusEnum("status").notNull().default("pending"),
    /** The in-game `EmergencyCalls` externalId this call was converted from (dedupe). */
    externalRef: text("external_ref"),
    closingSummary: text("closing_summary"),
    createdByAccountId: uuid("created_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    ...timestamps
  },
  (table) => ({
    statusIdx: index("cad_calls_status_idx").on(table.status),
    numberIdx: uniqueIndex("cad_calls_number_idx").on(table.callNumber),
    externalRefIdx: uniqueIndex("cad_calls_external_ref_idx")
      .on(table.externalRef)
      .where(sql`${table.externalRef} is not null`)
  })
);

/**
 * An on-duty CAD unit. Units are CAD-authoritative (a member goes on duty in the
 * CAD); when that member is in-game (matched by Roblox id) the frontend overlays
 * their live location/callsign as complementary data. A member has at most one
 * active unit at a time (`offDutyAt is null`); `assignedCallId` is the unit's
 * current call.
 */
export const cadUnits = pgTable(
  "cad_units",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => communityMemberships.id, { onDelete: "cascade" }),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
    callsign: text("callsign"),
    /** Key of an entry in `cadSettings.unitStatuses`. */
    status: text("status").notNull().default("available"),
    assignedCallId: uuid("assigned_call_id").references(() => cadCalls.id, { onDelete: "set null" }),
    notes: text("notes"),
    onDutyAt: timestamp("on_duty_at", { withTimezone: true }).notNull().defaultNow(),
    offDutyAt: timestamp("off_duty_at", { withTimezone: true }),
    createdByAccountId: uuid("created_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps
  },
  (table) => ({
    activeMemberIdx: uniqueIndex("cad_units_active_member_idx")
      .on(table.membershipId)
      .where(sql`${table.offDutyAt} is null`),
    assignedCallIdx: index("cad_units_assigned_call_id_idx").on(table.assignedCallId)
  })
);

/**
 * Someone calling for urgent help. Open until it's cleared; the CAD and the radio both
 * show it. A member has one open alert at a time.
 */
export const panicAlerts = pgTable(
  "panic_alerts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => communityMemberships.id, { onDelete: "cascade" }),
    /** Who it was, as shown at the time: their callsign may change afterwards. */
    callsign: text("callsign"),
    name: text("name").notNull(),
    /** The radio channel they were on. */
    channelId: uuid("channel_id").references(() => radioChannels.id, { onDelete: "set null" }),
    raisedAt: timestamp("raised_at", { withTimezone: true }).notNull().defaultNow(),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    acknowledgedByAccountId: uuid("acknowledged_by_account_id").references(
      () => platformAccounts.id,
      { onDelete: "set null" }
    ),
    clearedAt: timestamp("cleared_at", { withTimezone: true })
  },
  (table) => ({
    openMemberIdx: uniqueIndex("panic_alerts_open_member_idx")
      .on(table.membershipId)
      .where(sql`${table.clearedAt} is null`)
  })
);

/**
 * Time staff added to, or took off, someone's duty hours, e.g. when they forgot to go off
 * duty. The sessions themselves stay as they happened.
 */
export const dutyAdjustments = pgTable(
  "duty_adjustments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => communityMemberships.id, { onDelete: "cascade" }),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "cascade" }),
    /** The day it counts towards, in the community's time zone. */
    day: date("day", { mode: "string" }).notNull(),
    /** Negative to take time off. */
    minutes: integer("minutes").notNull(),
    reason: text("reason").notNull(),
    createdByAccountId: uuid("created_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    memberDayIdx: index("duty_adjustments_member_day_idx").on(table.membershipId, table.day)
  })
);

/** Someone asking not to be counted on for a while. Approved days ask for no duty hours. */
export const leaveRequests = pgTable(
  "leave_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => communityMemberships.id, { onDelete: "cascade" }),
    /** First and last day away, in the community's time zone. */
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    endsOn: date("ends_on", { mode: "string" }).notNull(),
    reason: text("reason").notNull(),
    status: leaveStatusEnum("status").notNull().default("pending"),
    /** What staff said with their decision. */
    answer: text("answer"),
    decidedByAccountId: uuid("decided_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    memberIdx: index("leave_requests_member_idx").on(table.membershipId, table.startsOn),
    statusIdx: index("leave_requests_status_idx").on(table.status),
    order: check("leave_requests_order", sql`${table.endsOn} >= ${table.startsOn}`)
  })
);

/**
 * A warning staff gave someone. It counts until it expires or is withdrawn, and the member
 * can appeal it once.
 */
export const warnings = pgTable(
  "warnings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => communityMemberships.id, { onDelete: "cascade" }),
    /** The department it's about, whose leads can see it. Null when it's the community's. */
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
    points: integer("points").notNull(),
    reason: text("reason").notNull(),
    /** Null when it never runs out. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    issuedByAccountId: uuid("issued_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    withdrawnByAccountId: uuid("withdrawn_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    appeal: text("appeal"),
    appealedAt: timestamp("appealed_at", { withTimezone: true }),
    /** What staff answered. An accepted appeal also withdraws the warning. */
    appealAnswer: text("appeal_answer"),
    appealAcceptedAt: timestamp("appeal_accepted_at", { withTimezone: true }),
    appealDeniedAt: timestamp("appeal_denied_at", { withTimezone: true }),
    appealDecidedByAccountId: uuid("appeal_decided_by_account_id").references(
      () => platformAccounts.id,
      { onDelete: "set null" }
    )
  },
  (table) => ({
    memberIdx: index("warnings_member_idx").on(table.membershipId, table.createdAt),
    openAppealIdx: index("warnings_open_appeal_idx")
      .on(table.appealedAt)
      .where(
        sql`${table.appealedAt} is not null and ${table.appealAcceptedAt} is null and ${table.appealDeniedAt} is null`
      )
  })
);

/** Append-only status history for a unit (each status change records actor + note). */
export const cadUnitStatusHistory = pgTable(
  "cad_unit_status_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    unitId: uuid("unit_id")
      .notNull()
      .references(() => cadUnits.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    note: text("note"),
    actorAccountId: uuid("actor_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    unitIdx: index("cad_unit_status_history_unit_id_idx").on(table.unitId)
  })
);

/** Dispatch notes on a call (soft-archived so removals keep an audit trail). */
export const cadCallNotes = pgTable(
  "cad_call_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    callId: uuid("call_id")
      .notNull()
      .references(() => cadCalls.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    authorAccountId: uuid("author_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    callIdx: index("cad_call_notes_call_id_idx").on(table.callId)
  })
);

/**
 * A BOLO ("be on the lookout") — CAD-native operational state, not a civilian
 * record type. A person BOLO links to a `characters` row; a vehicle BOLO links to
 * a `vehicles` row (the link is nullable + `set null` so a BOLO survives its
 * subject being archived, keeping the alert's history). A BOLO is `active` until an
 * officer deactivates it (attributed) or its optional `expiresAt` passes; the
 * effective active/expired/inactive state is derived, never stored separately.
 */
export const cadBolos = pgTable(
  "cad_bolos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: boloTypeEnum("type").notNull(),
    /** Linked character (person BOLO) — null for vehicle BOLOs or once archived. */
    characterId: uuid("character_id").references(() => characters.id, { onDelete: "set null" }),
    /** Linked vehicle (vehicle BOLO) — null for person BOLOs or once archived. */
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description"),
    reason: text("reason"),
    active: boolean("active").notNull().default(true),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdByAccountId: uuid("created_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    deactivatedByAccountId: uuid("deactivated_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps
  },
  (table) => ({
    activeIdx: index("cad_bolos_active_idx").on(table.active),
    characterIdx: index("cad_bolos_character_id_idx").on(table.characterId),
    vehicleIdx: index("cad_bolos_vehicle_id_idx").on(table.vehicleId)
  })
);

/**
 * A Fire/EMS incident report — the CAD-native post-incident documentation a
 * Fire/EMS unit files. Units and calls themselves reuse the shared
 * dispatch model (`cad_units`/`cad_calls`); this is the only Fire/EMS-specific
 * record type. An incident may link to the `cad_calls` row it came from (nullable +
 * `set null` so the report survives the call being purged) and to the department
 * that filed it. `incidentNumber` is sequential (max+1 on create).
 * A `draft` is editable; `filed` is the finalized report. Patient care notes and
 * rescue logs are child rows.
 */
export const cadIncidentReports = pgTable(
  "cad_incident_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    incidentNumber: integer("incident_number").notNull(),
    /** Key of an entry in `cadSettings.incidentTypes`. */
    type: text("type").notNull(),
    status: cadIncidentStatusEnum("status").notNull().default("draft"),
    /** The dispatch call this incident came from, if any (survives call deletion). */
    callId: uuid("call_id").references(() => cadCalls.id, { onDelete: "set null" }),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    narrative: text("narrative"),
    location: text("location"),
    postal: text("postal"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    filedAt: timestamp("filed_at", { withTimezone: true }),
    authorAccountId: uuid("author_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    statusIdx: index("cad_incident_reports_status_idx").on(table.status),
    numberIdx: uniqueIndex("cad_incident_reports_number_idx").on(table.incidentNumber),
    callIdx: index("cad_incident_reports_call_id_idx").on(table.callId)
  })
);

/**
 * A patient care note on an incident report (sensitive medical detail). Only used
 * when the community enables patient care notes (`cad_settings.fireEms`). The
 * patient may optionally link to a character (`set null` to survive the
 * character being archived). Soft-archived so removals keep history.
 */
export const cadIncidentPatientNotes = pgTable(
  "cad_incident_patient_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    incidentId: uuid("incident_id")
      .notNull()
      .references(() => cadIncidentReports.id, { onDelete: "cascade" }),
    /** Free-text patient name (used when no character is linked). */
    patientName: text("patient_name"),
    /** Optional link to a character. */
    patientCharacterId: uuid("patient_character_id").references(() => characters.id, {
      onDelete: "set null"
    }),
    /** Structured patient care (all optional): chief complaint, vitals, transport. */
    chiefComplaint: text("chief_complaint"),
    vitals: jsonb("vitals").$type<PatientVitals>(),
    transport: text("transport"),
    narrative: text("narrative").notNull(),
    authorAccountId: uuid("author_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    incidentIdx: index("cad_incident_patient_notes_incident_id_idx").on(table.incidentId)
  })
);

/**
 * A rescue-log entry on an incident report (an action taken during the response).
 * Soft-archived so removals keep history.
 */
export const cadIncidentRescueEntries = pgTable(
  "cad_incident_rescue_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    incidentId: uuid("incident_id")
      .notNull()
      .references(() => cadIncidentReports.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    outcome: text("outcome"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    authorAccountId: uuid("author_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    incidentIdx: index("cad_incident_rescue_entries_incident_id_idx").on(table.incidentId)
  })
);

/**
 * Owner-defined license types (Driver, CCW, …). Like datasets, the type itself
 * is owner-authored — there is no built-in license. Its fields live in the
 * `license_type` record-type schema keyed by this type's id. Soft-archived
 * rather than deleted so issued licenses keep their type reference.
 */
export const licenseTypes = pgTable(
  "license_types",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** URL slug, unique within the community. */
    slug: text("slug").notNull(),
    description: text("description"),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    slugIdx: uniqueIndex("license_types_slug_idx").on(table.slug)
  })
);

/**
 * A license of some type issued to / held by a character. Tracks the issuing
 * staff and dates; custom fields are stored against the owning license type's
 * schema.
 */
export const licenses = pgTable(
  "licenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    licenseTypeId: uuid("license_type_id")
      .notNull()
      .references(() => licenseTypes.id, { onDelete: "cascade" }),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    status: licenseStatusEnum("status").notNull().default("active"),
    values: jsonb("values").$type<Record<string, unknown>>().notNull().default({}),
    issuedByAccountId: uuid("issued_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedByAccountId: uuid("revoked_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps
  },
  (table) => ({
    characterIdx: index("licenses_character_id_idx").on(table.characterId),
    typeIdx: index("licenses_license_type_id_idx").on(table.licenseTypeId)
  })
);

/**
 * Citations, warrants, and arrests against a subject character — the first-class
 * record types, distinguished by `recordType`. Each shares a fixed core (subject
 * character, issuing officer, date/time, optional status) plus owner-defined
 * custom fields stored against its record-type schema. Lookup auto-fill is
 * applied as editable starting values on creation, never as a lock.
 */
export const civilianRecords = pgTable(
  "civilian_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** One of: citation, warrant, arrest. */
    recordType: recordTypeEnum("record_type").notNull(),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    /** Type-specific status (citation/warrant); null for arrests. */
    status: civilianRecordStatusEnum("status"),
    /** In-world date/time of the citation/warrant/arrest. */
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    /** Issuing/arresting officer — the staff member who recorded it. */
    issuedByAccountId: uuid("issued_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    values: jsonb("values").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps
  },
  (table) => ({
    typeIdx: index("civilian_records_type_idx").on(table.recordType),
    characterIdx: index("civilian_records_character_id_idx").on(table.characterId)
  })
);

/**
 * An application form. A `community` form recruits into the whole community (the
 * "join" form, used when the community's accessMode is `application`); a `department` form
 * recruits into one department. Its questions are owner-defined custom fields in
 * the `application_form` record-type schema keyed by this form's id. Soft-archived
 * so submitted responses keep their form reference.
 */
export const applicationForms = pgTable(
  "application_forms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: applicationFormKindEnum("kind").notNull().default("community"),
    title: text("title").notNull(),
    /** URL slug, unique within the community. */
    slug: text("slug").notNull(),
    description: text("description"),
    /** Department this form recruits into (required for kind=department, else null). */
    targetDepartmentId: uuid("target_department_id").references(() => departments.id, {
      onDelete: "cascade"
    }),
    status: applicationFormStatusEnum("status").notNull().default("draft"),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    slugIdx: uniqueIndex("application_forms_slug_idx").on(table.slug),
    kindIdx: index("application_forms_kind_idx").on(table.kind)
  })
);

/**
 * A submitted application. References the applicant's platform account (who need
 * not be a member yet for community forms). Answers are stored in `values` keyed
 * by the form's field-definition keys. On acceptance `resultMembershipId` points
 * at the membership created/affected.
 */
export const applicationResponses = pgTable(
  "application_responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    formId: uuid("form_id")
      .notNull()
      .references(() => applicationForms.id, { onDelete: "cascade" }),
    applicantAccountId: uuid("applicant_account_id")
      .notNull()
      .references(() => platformAccounts.id, { onDelete: "cascade" }),
    status: applicationResponseStatusEnum("status").notNull().default("submitted"),
    values: jsonb("values").$type<Record<string, unknown>>().notNull().default({}),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    decidedByAccountId: uuid("decided_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    /** What staff last wrote to the applicant. Notes to each other live in the events. */
    applicantMessage: text("applicant_message"),
    resultMembershipId: uuid("result_membership_id").references(() => communityMemberships.id, {
      onDelete: "set null"
    }),
    ...timestamps
  },
  (table) => ({
    formCreatedIdx: index("application_responses_form_created_idx").on(
      table.formId,
      table.createdAt
    ),
    statusIdx: index("application_responses_status_idx").on(table.status),
    applicantIdx: index("application_responses_applicant_idx").on(table.applicantAccountId),
    // At most one in-flight response per applicant per form; terminal responses
    // (accepted/denied/withdrawn) don't block re-applying.
    activeApplicantFormIdx: uniqueIndex("application_responses_active_applicant_form_idx")
      .on(table.formId, table.applicantAccountId)
      .where(sql`${table.status} in ('submitted', 'under_review', 'interview')`)
  })
);

/**
 * The review thread for a response: staff internal notes, interview entries,
 * status changes, and the final decision. Mirrors {@link memberHistory}; staff-only.
 */
export const applicationResponseEvents = pgTable(
  "application_response_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    responseId: uuid("response_id")
      .notNull()
      .references(() => applicationResponses.id, { onDelete: "cascade" }),
    actorAccountId: uuid("actor_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    type: applicationResponseEventTypeEnum("type").notNull(),
    /** Internal note body or interview details. */
    body: text("body"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    responseCreatedIdx: index("application_response_events_response_created_idx").on(
      table.responseId,
      table.createdAt
    )
  })
);

/**
 * A document or policy published within a community. The latest content (title,
 * summary, body) is denormalized here for fast reads; every content change also
 * writes a {@link documentVersions} snapshot. `visibility` is a single audience
 * rule governing who may read a published document; drafts are staff-only.
 * Soft-archived so version history is retained.
 */
export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    /** URL slug, unique within the community. */
    slug: text("slug").notNull(),
    /** Short summary shown in the document list. */
    summary: text("summary"),
    /** Current body content (markdown). */
    body: text("body").notNull().default(""),
    status: documentStatusEnum("status").notNull().default("draft"),
    /** Who may read this once published. */
    visibility: documentVisibilityEnum("visibility").notNull().default("members"),
    /** Target department when visibility is `department`. */
    departmentId: uuid("department_id").references(() => departments.id, {
      onDelete: "cascade"
    }),
    /** Rank ids allowed to read when visibility is `rank`. */
    visibleRankIds: jsonb("visible_rank_ids").$type<string[]>().notNull().default([]),
    /** Latest version number; bumped each time the content changes. */
    currentVersion: integer("current_version").notNull().default(1),
    createdByAccountId: uuid("created_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    updatedByAccountId: uuid("updated_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    slugIdx: uniqueIndex("documents_slug_idx").on(table.slug),
    statusIdx: index("documents_status_idx").on(table.status),
    departmentIdx: index("documents_department_id_idx").on(table.departmentId)
  })
);

/**
 * A point-in-time content snapshot of a document, written each time its
 * title/summary/body changes. Preserves history and the editor who made the
 * change; the current version is also denormalized on {@link documents}.
 */
export const documentVersions = pgTable(
  "document_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    title: text("title").notNull(),
    summary: text("summary"),
    body: text("body").notNull().default(""),
    editedByAccountId: uuid("edited_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    documentVersionIdx: uniqueIndex("document_versions_document_version_idx").on(
      table.documentId,
      table.version
    ),
    documentCreatedIdx: index("document_versions_document_created_idx").on(
      table.documentId,
      table.createdAt
    )
  })
);

/**
 * A timely announcement published within a community. `visibility` is the same
 * single audience rule as {@link documents} (who may read a published post);
 * drafts are staff-only. `pinned` floats a post to the top of the feed and
 * `publishedAt` records when it first went live. Soft-archived (deleting an
 * announcement archives it) so audit history stays meaningful.
 */
export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    /** URL slug, unique within the community. */
    slug: text("slug").notNull(),
    /** Short summary shown in the announcements feed. */
    summary: text("summary"),
    /** Announcement body (markdown). */
    body: text("body").notNull().default(""),
    status: announcementStatusEnum("status").notNull().default("draft"),
    /** Floats the announcement to the top of the feed. */
    pinned: boolean("pinned").notNull().default(false),
    /** When the announcement first went live; null while it is a draft. */
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** Who may read this once published. */
    visibility: announcementVisibilityEnum("visibility").notNull().default("members"),
    /** Target department when visibility is `department`. */
    departmentId: uuid("department_id").references(() => departments.id, {
      onDelete: "cascade"
    }),
    /** Rank ids allowed to read when visibility is `rank`. */
    visibleRankIds: jsonb("visible_rank_ids").$type<string[]>().notNull().default([]),
    createdByAccountId: uuid("created_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    updatedByAccountId: uuid("updated_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    slugIdx: uniqueIndex("announcements_slug_idx").on(table.slug),
    statusIdx: index("announcements_status_idx").on(table.status),
    departmentIdx: index("announcements_department_id_idx").on(table.departmentId)
  })
);

// --- Media library ------------------------------------------

/** What a stored image is for; drives which picker it appears in. Canonical list
 * lives in `@open8/types` (`imageScopes`). */
export const imageScopeEnum = pgEnum("image_scope", imageScopes);

/**
 * Platform-shipped default images (rank insignia, department icons, the ER:LC live
 * map), seeded/synced at API boot from the CDN system-asset manifest
 * (`GET /v1/system/assets`). The primary key is the stable manifest asset id, so a
 * reseed upserts in place. Globally readable through eligible pickers; never
 * editable or deletable by a community. `purposes` lists which scopes this default
 * is offered for; `metadata` carries asset-specific data (e.g. ER:LC map
 * calibration).
 */
export const platformImageAssets = pgTable("platform_image_assets", {
  /** Stable manifest asset id (e.g. "rank-chevron-1", "erlc-map"). */
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  /** Resolved public CDN URL. */
  url: text("url").notNull(),
  /** Stable CDN storage key (`system/<id>/<version>.<ext>`). */
  cdnKey: text("cdn_key").notNull(),
  purposes: jsonb("purposes").$type<ImageScope[]>().notNull().default([]),
  contentType: text("content_type").notNull(),
  width: integer("width"),
  height: integer("height"),
  version: text("version").notNull(),
  /** Manifest content hash (used to detect changes across reseeds). */
  hash: text("hash").notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  ...timestamps
});

/**
 * A community-owned image tracked by the API-side registry (the CDN still owns the
 * bytes; this row owns metadata, ownership, scope, and permission context). Powers
 * the "choose existing" picker and the owner/admin media library. `scope` decides
 * which field picker an image shows in; **sensitive** scopes
 * (`character_photo`/`record_image`) never appear in generic pickers, only in the
 * admin library. Existing field columns keep storing the plain CDN URL — this
 * registry sits alongside them for discovery/reuse, not as their source of truth.
 * Soft-archived so an image disappears from pickers without breaking references.
 */
export const communityImages = pgTable(
  "community_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scope: imageScopeEnum("scope").notNull(),
    /** Public CDN URL (what fields store and render). */
    url: text("url").notNull(),
    /** CDN storage key, when the image was uploaded through us. */
    cdnKey: text("cdn_key"),
    /** Optional human label shown in the media library. */
    label: text("label"),
    width: integer("width"),
    height: integer("height"),
    uploadedByAccountId: uuid("uploaded_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    /** Context for sensitive/entity-bound images (e.g. `membership`, `character`, `record`). */
    subjectType: text("subject_type"),
    subjectId: uuid("subject_id"),
    /** Custom-field key for record/character image-type fields. */
    fieldKey: text("field_key"),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    scopeIdx: index("community_images_scope_idx").on(table.scope),
    keyIdx: index("community_images_key_idx").on(table.cdnKey),
    subjectIdx: index("community_images_subject_idx").on(table.subjectType, table.subjectId)
  })
);

// --- Open8 Radio (voice) --------------------------------------------------

/**
 * A community-scoped grouping for radio channels. Organization only — a category
 * never changes what a channel is or who may join it; it just orders the tree.
 * Hard-deleted when removed (its channels fall back to uncategorized via
 * `set null`), since it carries no history of its own.
 */
export const radioChannelCategories = pgTable(
  "radio_channel_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** Order within the community's channel tree. */
    position: integer("position").notNull().default(0),
    ...timestamps
  },
  (table) => ({
    positionIdx: index("radio_channel_categories_position_idx").on(table.position)
  })
);

/**
 * A community-scoped radio voice channel — one kind of channel, slug-routed like
 * everything else. Presence, connections, and speaking state are NOT stored here:
 * who's connected lives in an in-memory presence map fed by LiveKit webhooks.
 * Per-channel join/speak grants live in `radio_channel_access`;
 * no access rows means the channel is open to the whole community. Soft-archived
 * so a slug frees up for reuse once a channel is deleted.
 */
export const radioChannels = pgTable(
  "radio_channels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Organizing category (null = uncategorized, shown at the tree's top level). */
    categoryId: uuid("category_id").references(() => radioChannelCategories.id, {
      onDelete: "set null"
    }),
    name: text("name").notNull(),
    /** URL slug, unique within the community among live (non-archived) channels. */
    slug: text("slug").notNull(),
    description: text("description"),
    /** Order within its category (or the top level when uncategorized). */
    position: integer("position").notNull().default(0),
    /** Locked channels can't be joined except by staff who can moderate/manage radio. */
    locked: boolean("locked").notNull().default(false),
    /**
     * How the channel handles two people keying up at once. `open` is a free-for-all
     * (anyone may talk over anyone); `single` is trunked-radio floor control — one
     * transmission at a time, and a priority speaker takes the floor from a non-priority
     * one. Priority itself is granted per access rule (`radio_channel_access.priority`).
     */
    transmitMode: radioTransmitModeEnum("transmit_mode").notNull().default("open"),
    /** Max concurrent participants (null = unlimited). */
    userLimit: integer("user_limit"),
    /** Whether members land here by default when they open Radio. */
    isDefault: boolean("is_default").notNull().default(false),
    createdByAccountId: uuid("created_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    ...timestamps,
    ...archiveFields
  },
  (table) => ({
    slugIdx: uniqueIndex("radio_channels_slug_idx")
      .on(table.slug)
      .where(sql`${table.archivedAt} is null`),
    positionIdx: index("radio_channels_position_idx").on(table.categoryId, table.position),
    // At most one default channel, among live channels.
    defaultIdx: uniqueIndex("radio_channels_default_idx")
      .on(table.isDefault)
      .where(sql`${table.isDefault} and ${table.archivedAt} is null`)
  })
);

/**
 * A per-channel access rule. Each row grants joining (subscribe) and/or speaking
 * (publish) to one subject — `everyone` (channel-wide, `subjectId` null), a whole
 * `department`'s membership, or a single `rank` — using the same
 * subjectType + subjectId polymorphic shape as `discord_role_mappings`. A channel
 * with no rows is open to the whole community.
 */
export const radioChannelAccess = pgTable(
  "radio_channel_access",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => radioChannels.id, { onDelete: "cascade" }),
    subjectType: radioChannelAccessSubjectEnum("subject_type").notNull(),
    /** A rank id or department id; null when subjectType is `everyone`. */
    subjectId: uuid("subject_id"),
    /** Grants joining (subscribing to) the channel. */
    canJoin: boolean("can_join").notNull().default(true),
    /** Grants speaking (publishing) in the channel. */
    canSpeak: boolean("can_speak").notNull().default(false),
    /**
     * Marks the subject a priority speaker: their transmission ducks everyone else on
     * an `open` channel and takes the floor on a `single` channel. Meaningless without
     * `canSpeak`, which the API enforces when saving a rule set.
     */
    priority: boolean("priority").notNull().default(false),
    ...timestamps
  },
  (table) => ({
    channelIdx: index("radio_channel_access_channel_id_idx").on(table.channelId),
    // One rule per department/rank subject per channel. Two partial indexes cover
    // the subject and everyone cases, since Postgres treats NULLs as distinct.
    channelSubjectIdx: uniqueIndex("radio_channel_access_channel_subject_idx")
      .on(table.channelId, table.subjectType, table.subjectId)
      .where(sql`${table.subjectId} is not null`),
    // ...and at most one everyone rule per channel.
    channelEveryoneIdx: uniqueIndex("radio_channel_access_channel_everyone_idx")
      .on(table.channelId)
      .where(sql`${table.subjectType} = 'everyone'`)
  })
);

/**
 * A staff mute on Radio. Unlike presence, a mute is a moderation *decision*, so it
 * outlives the connection: it is enforced at token mint (the member's LiveKit token
 * is issued without publish rights) rather than by muting a live track, which means
 * rejoining or hopping channels no longer clears it. Community-scoped on purpose —
 * a per-channel mute would just be an invitation to move one channel over. One live
 * row per member; unmuting deletes it.
 */
export const radioMemberMutes = pgTable(
  "radio_member_mutes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => communityMemberships.id, { onDelete: "cascade" }),
    /** Who muted them, kept for the "muted by" line in the UI. */
    mutedByAccountId: uuid("muted_by_account_id").references(() => platformAccounts.id, {
      onDelete: "set null"
    }),
    /** Optional staff note shown to moderators (never to the muted member). */
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    membershipIdx: uniqueIndex("radio_member_mutes_membership_idx").on(table.membershipId)
  })
);

/**
 * The Radio metadata log: operational connection history (join/leave, transmit
 * start/stop, connection failures), NOT presence and NOT audit. Presence stays
 * in-memory; this is a thin append-only trail
 * of connection lifecycle events, minted alongside the LiveKit token and written
 * from webhook events. No audio, transcripts, or media are ever stored. `channelId`
 * is `set null` so a channel can be deleted without erasing its connection history.
 */
export const radioConnectionMetadata = pgTable(
  "radio_connection_metadata",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The connecting member; `set null` keeps history when a membership is deleted. */
    membershipId: uuid("membership_id").references(() => communityMemberships.id, {
      onDelete: "set null"
    }),
    channelId: uuid("channel_id").references(() => radioChannels.id, { onDelete: "set null" }),
    action: radioMetadataActionEnum("action").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    createdIdx: index("radio_connection_metadata_created_idx").on(table.createdAt),
    channelIdx: index("radio_connection_metadata_channel_id_idx").on(table.channelId),
    memberIdx: index("radio_connection_metadata_membership_id_idx").on(
      table.membershipId,
      table.createdAt
    )
  })
);

export const platformAccountRelations = relations(platformAccounts, ({ one, many }) => ({
  user: one(user, {
    fields: [platformAccounts.userId],
    references: [user.id]
  }),
  memberships: many(communityMemberships)
}));
