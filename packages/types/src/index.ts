/**
 * How a community admits members and whether it's publicly discoverable.
 * `private` = invite only, not discoverable; `application` = discoverable, join
 * by application; `public` = discoverable, anyone joins instantly.
 */
export const communityAccessModes = ["private", "application", "public"] as const;
export type CommunityAccessMode = (typeof communityAccessModes)[number];

/** Canonical user-facing labels for the access modes (shared by every app's UI). */
export const communityAccessModeLabels: Record<CommunityAccessMode, string> = {
  private: "Only people you add",
  application: "They apply and staff decide",
  public: "Anyone can join"
};

export const memberStatuses = ["active", "suspended", "removed", "banned"] as const;
export type MemberStatus = (typeof memberStatuses)[number];

/** A form recruits into the whole community or into a single department. */
export const applicationFormKinds = ["community", "department"] as const;
export type ApplicationFormKind = (typeof applicationFormKinds)[number];

/** Lifecycle of an application form (whether it accepts submissions). */
export const applicationFormStatuses = ["draft", "open", "closed"] as const;
export type ApplicationFormStatus = (typeof applicationFormStatuses)[number];

/** Review pipeline status of a single submitted response. */
export const applicationResponseStatuses = [
  "submitted",
  "under_review",
  "interview",
  "accepted",
  "denied",
  "withdrawn"
] as const;
export type ApplicationResponseStatus = (typeof applicationResponseStatuses)[number];

/** Colours an admin can give an entry in a CAD list. Each is a `Badge` variant. */
export const cadOptionColors = [
  "neutral",
  "primary",
  "info",
  "success",
  "warning",
  "destructive"
] as const;
export type CadOptionColor = (typeof cadOptionColors)[number];

/**
 * An entry in one of the CAD lists admins edit. Rows store the `key`, which never
 * changes. A `removed` entry is no longer offered, but rows that already use it
 * still need its name and colour.
 */
export interface CadOption {
  key: string;
  label: string;
  color: CadOptionColor;
  removed?: boolean;
  /** Call priorities only: the one new calls start with. */
  isDefault?: boolean;
}

/** Every CAD list admins edit, in order and with removed entries included. */
export interface CadLists {
  unitStatuses: CadOption[];
  /** Most urgent first. */
  callPriorities: CadOption[];
  /** Fire/EMS incident report types. */
  incidentTypes: CadOption[];
}

/** The lists until an admin edits them. */
export const defaultCadLists: CadLists = {
  unitStatuses: [
    { key: "available", label: "Available", color: "success" },
    { key: "busy", label: "Busy", color: "warning" },
    { key: "en_route", label: "En route", color: "info" },
    { key: "on_scene", label: "On scene", color: "info" },
    { key: "transporting", label: "Transporting", color: "info" },
    { key: "off_duty", label: "Off duty", color: "neutral" }
  ],
  callPriorities: [
    { key: "critical", label: "Critical", color: "destructive" },
    { key: "high", label: "High", color: "warning" },
    { key: "medium", label: "Medium", color: "info", isDefault: true },
    { key: "low", label: "Low", color: "neutral" }
  ],
  incidentTypes: [
    { key: "fire", label: "Fire", color: "destructive" },
    { key: "medical", label: "Medical", color: "info" },
    { key: "rescue", label: "Rescue", color: "warning" },
    { key: "other", label: "Other", color: "neutral" }
  ]
};

/** Statuses the CAD sets itself (on duty, assigned to a call, off duty), so they can't be removed. */
export const builtInUnitStatuses = ["available", "en_route", "off_duty"] as const;

/**
 * Dispatch call lifecycle: a call starts `pending`, becomes `assigned` once units
 * are attached, `active` while being worked, then `resolved` (closed with a summary)
 * or `cancelled`. Dispatch creates and owns calls; in-game 911s only suggest them.
 */
export const callStatuses = ["pending", "assigned", "active", "resolved", "cancelled"] as const;
export type CallStatus = (typeof callStatuses)[number];

/**
 * CAD modules a community can run. The owner toggles which tools exist at all;
 * who may *use* an enabled module is still governed by ranks and
 * the `cad.*` permissions (see `@open8/permissions`). Order is the order shown in
 * the CMS configuration screen.
 */
export const cadModules = [
  "civilians",
  "vehicles",
  "dispatch",
  "bolos",
  "warrants",
  "citations",
  "arrests",
  "mdt",
  "fire_ems"
] as const;
export type CadModule = (typeof cadModules)[number];

export interface CadModuleDefinition {
  key: CadModule;
  label: string;
  description: string;
}

/** Human-readable catalog for the CAD module-settings UI. Shared by API + apps. */
export const cadModuleCatalog: readonly CadModuleDefinition[] = [
  { key: "civilians", label: "Civilian profiles", description: "Look up people's characters and their records." },
  { key: "vehicles", label: "Vehicle registry", description: "Look up plates and who they belong to." },
  { key: "dispatch", label: "Dispatch", description: "Units on duty, calls and the dispatch board." },
  { key: "bolos", label: "BOLOs", description: "Alerts to look out for a person or a vehicle." },
  { key: "warrants", label: "Warrants", description: "Put out warrants and mark them as served." },
  { key: "citations", label: "Citations", description: "Write tickets and see which are paid." },
  { key: "arrests", label: "Arrest records", description: "Write up arrests." },
  { key: "mdt", label: "Search", description: "One search for people, vehicles and records." },
  { key: "fire_ems", label: "Fire / EMS", description: "Fire and EMS units, and their incident reports." }
];

export const warrantStatuses = ["active", "served", "expired", "voided"] as const;
export type WarrantStatus = (typeof warrantStatuses)[number];

export const citationStatuses = ["issued", "paid", "voided"] as const;
export type CitationStatus = (typeof citationStatuses)[number];

/**
 * Every value `civilianRecords.status` may hold — the union of the warrant and
 * citation lifecycles ("voided" is shared); arrests carry no status (null). Which
 * subset applies to a record type is validated per type in the routes.
 */
export const civilianRecordStatuses = ["active", "served", "expired", "voided", "issued", "paid"] as const;
export type CivilianRecordStatus = (typeof civilianRecordStatuses)[number];

/**
 * A BOLO ("be on the lookout") is CAD-native — not a civilian record type — and
 * links to a character (a person BOLO) or vehicle (a vehicle BOLO).
 */
export const boloTypes = ["person", "vehicle"] as const;
export type BoloType = (typeof boloTypes)[number];

/**
 * A BOLO's effective state, derived (never stored): `active` while live and not
 * past its expiry, `expired` once `expiresAt` passes, `inactive` once an officer
 * deactivates it. Storage is a boolean `active` + optional `expiresAt`.
 */
export const boloEffectiveStatuses = ["active", "expired", "inactive"] as const;
export type BoloEffectiveStatus = (typeof boloEffectiveStatuses)[number];

/** Incident-report lifecycle: a `draft` is editable; `filed` is the finalized report. */
export const cadIncidentStatuses = ["draft", "filed"] as const;
export type CadIncidentStatus = (typeof cadIncidentStatuses)[number];

/**
 * The closed/inactive CAD entity kinds the history surface can filter by. History is
 * a read view over already-modeled entities (no new storage); retention is a
 * non-destructive read window (see `historyRetentionDays`).
 */
export const cadHistoryEntityTypes = [
  "call",
  "unit",
  "bolo",
  "warrant",
  "citation",
  "arrest",
  "note"
] as const;
export type CadHistoryEntityType = (typeof cadHistoryEntityTypes)[number];

/** Structured vitals captured on a Fire/EMS patient-care note (all optional). */
export interface PatientVitals {
  /** Blood pressure, e.g. "120/80". */
  bp?: string;
  /** Heart rate (bpm). */
  hr?: string;
  /** Respiratory rate. */
  rr?: string;
  /** Oxygen saturation (%). */
  spo2?: string;
}

/**
 * One entry in a CAD entity's activity feed — a projection of the audit log
 * (who did what, when) for a single object, surfaced in-window to members who
 * hold `cad.records.read`.
 */
export interface CadActivityEntry {
  id: string;
  action: string;
  actorName: string | null;
  reason: string | null;
  createdAt: string;
  metadata: Record<string, unknown>;
}

export const recordTypes = [
  "character",
  "vehicle",
  "citation",
  "warrant",
  "arrest",
  "license_type",
  "dataset",
  "application_form"
] as const;
export type RecordType = (typeof recordTypes)[number];

/** First-class record types: one schema each, no `targetId`. */
export const firstClassRecordTypes = [
  "character",
  "vehicle",
  "citation",
  "warrant",
  "arrest"
] as const;
export type FirstClassRecordType = (typeof firstClassRecordTypes)[number];

export const fieldTypes = [
  "text",
  "number",
  "money",
  "date",
  "boolean",
  "select",
  "lookup",
  "image"
] as const;
export type FieldType = (typeof fieldTypes)[number];

/**
 * Hard ceiling on a submitted `text` field value, applied on top of whatever the
 * schema author set as that field's `config.maxLength`. A schema may carry no
 * limit of its own, but nothing in a record is a document — an unbounded value is
 * a storage and layout problem, not a feature. The API enforces this; the CMS
 * mirrors it as `maxlength` so the limit is felt while typing.
 */
export const TEXT_VALUE_LIMIT = { single: 500, multiline: 5000 } as const;

/**
 * Optional shape constraint on a `text` field, set by whoever builds the schema
 * (`config.format`). A curated catalog rather than a free-form regex on purpose:
 * a community-authored pattern would be compiled and run inside the API's request
 * path on every record save, and one catastrophically-backtracking expression
 * would stall the whole single-threaded process for every other community. These
 * are ours, and they are all linear.
 *
 * `label`/`hint` are the CMS's copy for the schema editor and the field's own
 * help text; `inputMode` drives the mobile keyboard on the value input.
 */
export const textFormats = {
  digits: {
    label: "Digits only",
    hint: "Numbers only.",
    pattern: /^[0-9]+$/,
    inputMode: "numeric" as const
  },
  phone: {
    // Deliberately shape-only: phone numbering plans differ per country and a
    // roleplay number isn't dialled anyway. `minDigits` is what stops "((( )))"
    // from passing, without a digit-counting lookahead in the expression.
    label: "Phone number",
    hint: "Digits, with optional spaces, dashes, brackets or a leading +.",
    pattern: /^\+?[0-9 ().-]{6,24}$/,
    minDigits: 7,
    inputMode: "tel" as const
  },
  height: {
    label: "Height",
    hint: "Feet and inches (5'11\") or centimetres (180cm).",
    pattern: /^(?:[1-8]' ?(?:1[01]|[0-9])"?|[1-9][0-9]{1,2} ?(?:cm|CM))$/,
    inputMode: "text" as const
  },
  email: {
    label: "Email address",
    hint: "An email address.",
    pattern: /^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/,
    inputMode: "email" as const
  },
  url: {
    label: "Link",
    hint: "A http(s) link.",
    pattern: /^https?:\/\/[^\s]+$/,
    inputMode: "url" as const
  }
} as const;

export type TextFormat = keyof typeof textFormats;

export function isTextFormat(value: unknown): value is TextFormat {
  return typeof value === "string" && Object.hasOwn(textFormats, value);
}

/** Whether `value` satisfies `format`. One implementation for the API and the CMS. */
export function matchesTextFormat(format: TextFormat, value: string): boolean {
  const spec = textFormats[format];
  if (!spec.pattern.test(value)) return false;
  const minDigits = "minDigits" in spec ? spec.minDigits : 0;
  if (minDigits > 0) {
    let digits = 0;
    for (const char of value) if (char >= "0" && char <= "9") digits++;
    if (digits < minDigits) return false;
  }
  return true;
}

export const datasetKinds = ["penal_code", "ten_codes", "custom"] as const;
export type DatasetKind = (typeof datasetKinds)[number];

export const licenseStatuses = ["active", "suspended", "revoked", "expired"] as const;
export type LicenseStatus = (typeof licenseStatuses)[number];

/** Built-in dataset kinds: at most one dataset of each, embedded by the CAD. */
export const builtInDatasetKinds = ["penal_code", "ten_codes"] as const;
export type BuiltInDatasetKind = (typeof builtInDatasetKinds)[number];

/** Who may read a published document — a single audience rule per document. */
export const documentVisibilities = ["members", "department", "rank", "staff"] as const;
export type DocumentVisibility = (typeof documentVisibilities)[number];

/** Whether a document is a staff-only draft or visible to its audience. */
export const documentStatuses = ["draft", "published"] as const;
export type DocumentStatus = (typeof documentStatuses)[number];

/** Who may read a published announcement — the same audience rule as documents. */
export const announcementVisibilities = ["members", "department", "rank", "staff"] as const;
export type AnnouncementVisibility = (typeof announcementVisibilities)[number];

/** Whether an announcement is a staff-only draft or visible to its audience. */
export const announcementStatuses = ["draft", "published"] as const;
export type AnnouncementStatus = (typeof announcementStatuses)[number];

export const auditActionTypes = [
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
] as const;
export type AuditActionType = (typeof auditActionTypes)[number];

/** Functional areas an audit event belongs to (for filtering the audit log). */
export const auditAreas = [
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
] as const;
export type AuditArea = (typeof auditAreas)[number];

/** State of a community's Discord connection. */
export const discordConnectionStatuses = ["connected", "error", "disconnected"] as const;
export type DiscordConnectionStatus = (typeof discordConnectionStatuses)[number];

/** Result of a single Discord sync attempt. */
export const discordSyncStatuses = ["ok", "error", "skipped"] as const;
export type DiscordSyncStatus = (typeof discordSyncStatuses)[number];

/** What a community-wide role sync would change in one Discord server. */
export interface DiscordSyncPreviewServer {
  connectionId: string;
  guildName: string | null;
  /** The mappings this preview counted, which confirming it puts into effect. */
  mappingIds: string[];
  /** Roles someone would gain or lose, with the names of the members. */
  roles: { id: string; name: string; gains: string[]; loses: string[] }[];
  /** Members whose nickname would change. */
  renames: string[];
  /** Why this server couldn't be checked. */
  error: string | null;
}

export interface PlatformAccount {
  id: string;
  userId: string;
  displayName: string;
  email: string | null;
  robloxUserId: string | null;
  robloxUsername: string | null;
  discordUserId: string | null;
  discordUsername: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Community {
  ownerAccountId: string;
  name: string;
  shortName: string | null;
  accessMode: CommunityAccessMode;
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
}

/** What new departments are coloured with, in turn, unless one is chosen. */
export const departmentColors = [
  "#2b4ea8",
  "#7c5b1b",
  "#a92b22",
  "#5a4a94",
  "#2f6b3c",
  "#9a4a14",
  "#8a2f6b",
  "#4a5868"
] as const;

/** A department an owner can start with, offered while setting the site up. */
export interface DepartmentTemplate {
  key: string;
  name: string;
  shortName: string;
  callsignFormat: string;
  color: string;
  iconUrl: string | null;
  /** Highest first. */
  ranks: { name: string; iconUrl: string | null }[];
}

/** Which first steps a new site has taken. Products that are off have no steps. */
export interface SetupChecklist {
  departments: boolean;
  members: boolean;
  discord: boolean;
  gameServer?: boolean;
  onDuty?: boolean;
  radio?: boolean;
}

export interface HomeSummary {
  me: {
    membershipId: string;
    slug: string;
    name: string;
    imageUrl: string | null;
    /** Their rank in the community as a whole, if any. */
    staffRank: { name: string; iconUrl: string | null } | null;
    departments: {
      id: string;
      name: string;
      shortName: string | null;
      color: string;
      iconUrl: string | null;
      callsign: string | null;
      rank: { name: string; iconUrl: string | null } | null;
    }[];
    discordUsername: string | null;
    hasCharacter: boolean;
  };
  /** Whether linking a Discord account does anything here. */
  discordConnected: boolean;
  /** The caller's own week, when hours are asked of them or they were on duty. */
  week: DutyWeek | null;
  /** The last day of the leave they're on. */
  onLeaveUntil: string | null;
  /** Applications waiting for a decision the caller could make. */
  applicationsWaiting: number;
  /** Leave requests the caller could answer. */
  leaveWaiting: number;
  /** Warnings that count against the caller. */
  ownWarnings: number;
  /** Appeals against warnings that the caller could answer. */
  appealsWaiting: number;
  /** Null for people who don't run the site, and once it's been hidden. */
  checklist: SetupChecklist | null;
}

/** What the sign-in page shows. It loads without a session, so all of this is public. */
export interface CommunityBranding {
  name: string;
  logoUrl: string | null;
  /** `#rrggbb`, or null for Open8's own colour. */
  accentColor: string | null;
}

/** How one of our services says it's doing. Names settings, never their values. */
export interface ServiceReport {
  /** `.env` settings it can't work without. */
  missing: string[];
  problem: string | null;
}

/** One row of the CMS connections page. */
export interface StatusCheck {
  key: "sign_in" | "discord" | "game_server" | "radio" | "images";
  status: "ok" | "off" | "not_set_up" | "error" | "unreachable";
  missing: string[];
  message: string | null;
  /** This site's addresses that the provider has to be told about. */
  addresses: string[];
}

export interface CommunityMembership {
  id: string;
  accountId: string;
  status: MemberStatus;
  joinedAt: Date | null;
  removedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuditLogEntry {
  id: string;
  actorAccountId: string | null;
  area: AuditArea;
  action: AuditActionType;
  objectType: string;
  objectId: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

// --- Game integration ----------------------------------------

/**
 * Game data provider. `erlc` is the ER:LC PRC V2 API (the first provider);
 * `custom` is reserved for a future Luau SDK that pushes the same normalized
 * model from custom games. The CAD only ever reads the normalized model below —
 * it never knows which provider a community uses.
 */
export const gameProviders = ["erlc", "custom"] as const;
export type GameProvider = (typeof gameProviders)[number];

/**
 * State of a community's game connection. `connected` = the last sync succeeded;
 * `error` = the stored key/server rejected the last call; `disconnected` = the
 * owner disconnected (the stored key is cleared).
 */
export const gameConnectionStatuses = ["connected", "error", "disconnected"] as const;
export type GameConnectionStatus = (typeof gameConnectionStatuses)[number];

/**
 * An encrypted secret at rest (AES-256-GCM), all base64. Backs the ER:LC server
 * key in `game_connections.credentials`; only `apps/integrations` holds the key
 * to decrypt it, and it is never returned to the client.
 */
export interface EncryptedSecret {
  iv: string;
  authTag: string;
  ciphertext: string;
}

/**
 * Live-map calibration: maps a game world `x`/`z` coordinate onto the base map
 * image. Stored as world extents (the world coordinates at the image's edges); a
 * consumer normalizes `(x - worldMinX) / (worldMaxX - worldMinX)` → 0..1 → pixels.
 * The ER:LC default ships as a platform asset; custom games supply their own.
 */
export interface CadMapCalibration {
  worldMinX: number;
  worldMaxX: number;
  worldMinZ: number;
  worldMaxZ: number;
}

/**
 * Live-map configuration on `cad_settings`. `source` selects the
 * platform-maintained ER:LC map or a community-uploaded custom map. Client-facing
 * API payloads resolve `imageUrl` and `calibration` for the ER:LC platform asset.
 * `calibration` null ⇒ positions can't be plotted yet (show a "set up your map" state).
 */
export type CadMapSource = "erlc_default" | "custom";

export interface CadMapConfig {
  source: CadMapSource;
  imageUrl: string | null;
  calibration: CadMapCalibration | null;
  /**
   * Response-only, never persisted: whether `calibration` is the community's own
   * override or the platform-maintained default resolved for the ER:LC map. The
   * CMS needs the distinction to offer "back to the platform default" — without
   * it a community that once saved the settings page is silently pinned to a
   * snapshot of whatever the default was that day.
   */
  calibrationSource?: "community" | "platform";
}

// --- Media library & image scopes ---------------------------

/**
 * What a stored image is *for*. Scopes drive which pickers an image shows up in
 * so an unrelated upload never leaks into the wrong field. `community_brand`
 * covers a community's logo/banner; `cad_map` a custom live-map base image;
 * `character_photo`/`record_image` are **sensitive** (tied to a person/record) and
 * only ever appear in the owner/admin media library, never in generic field
 * pickers. `general` is a catch-all reusable bucket.
 */
export const imageScopes = [
  "community_brand",
  "department_icon",
  "rank_icon",
  "cad_map",
  "character_photo",
  "record_image",
  "general"
] as const;
export type ImageScope = (typeof imageScopes)[number];

export interface ImageScopeDefinition {
  key: ImageScope;
  label: string;
  /** Sensitive scopes are hidden from generic field pickers; admin library only. */
  sensitive: boolean;
}

/** Human-readable catalog for the media library UI. Shared by API + apps. */
export const imageScopeCatalog: readonly ImageScopeDefinition[] = [
  { key: "community_brand", label: "Community logo and banner", sensitive: false },
  { key: "department_icon", label: "Department badges", sensitive: false },
  { key: "rank_icon", label: "Rank insignia", sensitive: false },
  { key: "cad_map", label: "Maps", sensitive: false },
  { key: "character_photo", label: "Character photos", sensitive: true },
  { key: "record_image", label: "Pictures in records", sensitive: true },
  { key: "general", label: "Other", sensitive: false }
];

/** Scopes that must never surface in a generic field picker. */
export const sensitiveImageScopes: readonly ImageScope[] = imageScopeCatalog
  .filter((scope) => scope.sensitive)
  .map((scope) => scope.key);

/**
 * A community-owned image tracked by the API-side registry (the CDN still owns the
 * bytes). Powers the "choose existing" picker and the owner media library.
 */
export interface CommunityImage {
  id: string;
  scope: ImageScope;
  url: string;
  cdnKey: string | null;
  label: string | null;
  width: number | null;
  height: number | null;
  uploadedByAccountId: string | null;
  /** Optional linkage for sensitive/context-bound images (e.g. a character photo). */
  subjectType: string | null;
  subjectId: string | null;
  fieldKey: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * A platform-shipped default image (rank insignia, department icon, ER:LC map),
 * seeded from the CDN system-asset manifest. Globally readable through eligible
 * pickers; never editable or deletable by a community.
 */
export interface PlatformImageAsset {
  /** Stable manifest asset id (e.g. "rank-chevron-1", "erlc-map"). */
  id: string;
  label: string;
  url: string;
  purposes: ImageScope[];
  contentType: string;
  width: number | null;
  height: number | null;
  version: string;
  metadata: Record<string, unknown>;
}

/**
 * Fire/EMS configuration on `cad_settings`. Patient care notes carry
 * sensitive medical detail, so they're opt-in (`patientCareNotes`);
 * when off, the patient-note endpoints/surface are unavailable.
 */
export interface CadFireEmsConfig {
  patientCareNotes: boolean;
}

/**
 * CAD history configuration on `cad_settings`. `retentionDays` is an
 * owner-set read window in days (null ⇒ no limit). History is never destructively deleted.
 */
export interface CadHistoryConfig {
  retentionDays: number | null;
}

/**
 * The provider-agnostic live model every provider produces and every consumer
 * reads. Ephemeral (held in memory by `apps/integrations`). The future Luau SDK
 * targets this exact contract.
 */
export interface LivePlayer {
  robloxId: string;
  name: string;
  team: string;
  callsign: string | null;
  permission: string;
  wantedLevel: number;
  location: {
    x: number;
    z: number;
    postal?: string;
    street?: string;
    building?: string;
  } | null;
}

export interface LiveVehicle {
  plate: string;
  owner: string;
  name: string;
  colorHex?: string;
  colorName?: string;
  texture?: string;
}

export interface IncomingCall {
  externalId: string;
  callNumber: number;
  callerRobloxId: string | null;
  /** The service the caller asked for, as the game names it ("Police"). */
  team?: string | null;
  description: string;
  startedAt: string;
  position?: { x: number; z: number } | null;
  /** The game's own human-readable location for the call ("Postal 218, Park Street"). */
  positionDescriptor?: string | null;
  /** Roblox ids of players attached to the call in-game (the caller plus any others). */
  playerRobloxIds?: string[];
  /**
   * Where the caller was standing the first time this call was seen, frozen there
   * for the life of the call. ER:LC often reports a 911 without its own
   * coordinates, so the caller's live position is the only place a postal can
   * come from — but read live it would follow the caller as they drive away, and
   * the tray and the convert form would disagree depending on when each rendered.
   */
  callerPlace?: { postal?: string; street?: string; building?: string } | null;
  /**
   * When the call stopped appearing in the game's snapshot (it despawned or was
   * handled in-game). Retained briefly afterwards so a dispatcher can still see and
   * convert it instead of it vanishing mid-triage; null while it is still live.
   */
  clearedAt?: string | null;
}

export interface LiveServerState {
  provider: GameProvider;
  online: boolean;
  players: LivePlayer[];
  vehicles: LiveVehicle[];
  incomingCalls: IncomingCall[];
  queue: number;
  fetchedAt: string;
}

/**
 * RESERVED — the normalized payload a future Luau SDK (`custom` provider)
 * pushes to the authenticated ingest seam instead of being polled. It carries the
 * same live model minus the fields the ingest endpoint stamps server-side
 * (`provider`, `fetchedAt`). The ingest endpoint + the SDK itself are
 * a later plan; this type fixes the contract so they target the exact same shape.
 */
export type SdkIngestPayload = Omit<LiveServerState, "provider" | "fetchedAt">;

/**
 * RESERVED — shape for non-CAD game events (kills, mod calls, command logs,
 * bans) parked for a future moderation panel. Explicitly out of scope for the CAD: not
 * ingested, stored, or surfaced now. Defined so the parked-event contract is stable.
 */
export interface ParkedModerationEvent {
  provider: GameProvider;
  /** e.g. "kill" | "mod_call" | "command_log" | "ban". */
  kind: string;
  occurredAt: string;
  actorRobloxId: string | null;
  targetRobloxId: string | null;
  detail: Record<string, unknown>;
}

// --- Open8 Radio (voice) --------------------------------------------------

/**
 * What a radio channel access rule targets: `everyone` (a channel-wide grant),
 * a whole `department`'s membership, or a single `rank`.
 */
export const radioChannelAccessSubjects = ["everyone", "department", "rank"] as const;
export type RadioChannelAccessSubject = (typeof radioChannelAccessSubjects)[number];

/**
 * How a channel arbitrates two people keying up at once. `open` is a free-for-all;
 * `single` is trunked-radio floor control — one transmission at a time, and a
 * priority speaker takes the floor from a non-priority one.
 */
export const radioTransmitModes = ["open", "single"] as const;
export type RadioTransmitMode = (typeof radioTransmitModes)[number];

export const radioTransmitModeLabels: Record<RadioTransmitMode, string> = {
  open: "Everyone is heard",
  single: "One at a time"
};

export const radioTransmitModeDescriptions: Record<RadioTransmitMode, string> = {
  open: "Anyone can talk at any time, even over someone else.",
  single: "One person talks at a time"
};

/** A community-scoped grouping for radio channels — organization only. */
export interface RadioChannelCategory {
  id: string;
  name: string;
  position: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * A community-scoped radio voice channel. One kind of channel, slug-routed like
 * everything else. Presence and speaking state are never persisted (they live in
 * an in-memory presence map fed by LiveKit); this is just the channel's config.
 */
export interface RadioChannel {
  id: string;
  categoryId: string | null;
  name: string;
  slug: string;
  description: string | null;
  position: number;
  locked: boolean;
  /** Floor-control mode: `open` (talk over each other) or `single` (one at a time). */
  transmitMode: RadioTransmitMode;
  userLimit: number | null;
  isDefault: boolean;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * A per-channel access rule: grants joining (subscribe) and/or speaking (publish)
 * to everyone, a department's members, or a single rank. A channel with no rules
 * is open to the whole community. `subjectId` is a
 * department or rank id, null when `subjectType` is `everyone`.
 */
export interface RadioChannelAccessRule {
  id: string;
  channelId: string;
  subjectType: RadioChannelAccessSubject;
  subjectId: string | null;
  canJoin: boolean;
  canSpeak: boolean;
  /** Priority speaker: ducks others on an open channel, preempts on a `single` one. */
  priority: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Explicit Radio client connection states. The client never renders `connected`
 * while the media connection is down; these are the only states it shows. The
 * `no_permission` / `channel_locked` / `device_missing` / `poor_connection`
 * states surface why a connection can't (or shouldn't) be treated as live.
 */
export const radioConnectionStates = [
  "disconnected",
  "connecting",
  "connected",
  "reconnecting",
  "transmitting",
  "no_permission",
  "channel_locked",
  "device_missing",
  "poor_connection"
] as const;
export type RadioConnectionState = (typeof radioConnectionStates)[number];

/** How many channels someone can listen to beside the one they talk on. */
export const MAX_LISTENED_CHANNELS = 5;

/** The department someone is on the radio for, to show as a plate. */
export interface RadioDepartment {
  name: string;
  shortName: string | null;
  color: string;
}

/**
 * A connected participant as seen in the presence map — resolved display identity
 * only ("callsign + name", e.g. "2L-14 Dan"), never raw account ids. Presence
 * is in-memory and fanned out over the Radio WebSocket, never a database row.
 * Live speaking state comes from LiveKit client events, not this map.
 */
export interface RadioParticipant {
  membershipId: string;
  channelId: string;
  /**
   * They only hear this channel, beside the one they're on. They can't talk here and don't
   * count towards its limit. Someone with two devices can be here and listen too.
   */
  listening: boolean;
  /** Resolved "callsign + name" identity. */
  displayName: string;
  /** The person's name without the callsign prefix, for two-line rendering. */
  name: string;
  callsign: string | null;
  /** The member's profile image, so presence lists show a face, not initials. */
  avatarUrl: string | null;
  department: RadioDepartment | null;
  /** Whether this participant's access lets them speak in the channel. */
  canSpeak: boolean;
  /** Whether they hold priority speaker in this channel. */
  priority: boolean;
  /** Whether staff have server-muted them (a moderation state, not device mute). */
  mutedByStaff: boolean;
  /** When they connected, so the UI can show how long they've been on the channel. */
  joinedAt: string;
}

/**
 * Presence map events fanned out over the Radio WebSocket (future realtime layer),
 * following the CAD realtime pattern. Presence is in-memory only — fed by LiveKit
 * webhooks — never database rows. `presence.snapshot` seeds a newly-connected
 * client; the `presence.participant_*` events are deltas; `access.changed` tells
 * clients to re-resolve (and may be followed by a server-side disconnect when a
 * member loses access to a channel).
 */
/** Someone calling for urgent help, shown in the CAD and on the radio until it's cleared. */
export interface PanicAlert {
  id: string;
  membershipId: string;
  callsign: string | null;
  name: string;
  /** The radio channel they were on when they called. */
  channelId: string | null;
  channelName: string | null;
  raisedAt: string;
  acknowledgedAt: string | null;
  /** Who told them help is coming. */
  acknowledgedByName: string | null;
}

export type RadioPresenceEvent =
  | {
      /** Every open panic alert, sent on connecting and whenever one changes. */
      type: "panics.updated";
      panics: PanicAlert[];
      sentAt: string;
    }
  | {
      type: "presence.snapshot";
      participants: RadioParticipant[];
      sentAt: string;
    }
  | {
      type: "presence.participant_joined";
      participant: RadioParticipant;
      sentAt: string;
    }
  | {
      type: "presence.participant_left";
      membershipId: string;
      channelId: string;
      listening: boolean;
      sentAt: string;
    }
  | {
      /** Staff moved someone; their own client follows by joining the new channel. */
      type: "member.moved";
      membershipId: string;
      fromChannelId: string;
      toChannelId: string;
      sentAt: string;
    }
  | {
      type: "access.changed";
      reason: string;
      sentAt: string;
    };

/**
 * Radio metadata-log actions (future realtime layer): connection-lifecycle events
 * recorded for operational history — never audio or transcripts. Distinct from the
 * audit log (staff actions), which uses the `radio.*` entries in `auditActionTypes`.
 */
export const radioMetadataActionTypes = [
  "channel_joined",
  "channel_left",
  "transmit_started",
  "transmit_stopped",
  "connection_failed"
] as const;
export type RadioMetadataActionType = (typeof radioMetadataActionTypes)[number];

/** Where a leave request is at. */
export const leaveStatuses = ["pending", "approved", "denied", "cancelled"] as const;
export type LeaveStatus = (typeof leaveStatuses)[number];

/** A warning as the member it's about sees it. Who gave it isn't theirs to know. */
export interface OwnWarning {
  id: string;
  points: number;
  reason: string;
  /** Null when it's about the community as a whole. */
  department: { id: string; name: string; shortName: string | null; color: string; iconUrl: string | null } | null;
  /** The points only add up while it counts. */
  state: "counts" | "expired" | "withdrawn";
  createdAt: string;
  /** The last day it counts, in the community's time zone. Null when it never runs out. */
  expiresOn: string | null;
  appeal: {
    text: string;
    sentAt: string;
    outcome: "waiting" | "accepted" | "denied";
    answer: string | null;
  } | null;
}

/** A warning as staff see it. */
export interface StaffWarning extends OwnWarning {
  member: { id: string; slug: string; name: string; imageUrl: string | null };
  /** What their warnings add up to today, counting only those the caller may see. */
  memberPoints: number;
  givenBy: string | null;
  withdrawnBy: string | null;
  answeredBy: string | null;
  /** Whether the caller may withdraw it or answer its appeal. */
  canManage: boolean;
}

/** Someone the caller may warn. */
export interface WarnablePerson {
  id: string;
  name: string;
  imageUrl: string | null;
  /** What it can be about: departments by id, or null for the community. */
  about: (string | null)[];
}

export interface DepartmentMark {
  id: string;
  name: string;
  shortName: string | null;
  color: string;
  iconUrl: string | null;
}

/** A week of someone's duty hours, against what their ranks ask for. */
export interface DutyWeek {
  /** First and last day, in the community's time zone. */
  startsOn: string;
  endsOn: string;
  isCurrent: boolean;
  minutes: number;
  /** One for each ladder that asks for hours. Without a department, any duty counts. */
  requirements: { department: DepartmentMark | null; minutes: number; neededMinutes: number }[];
  leaveDays: number;
  /** A requirement isn't met, or not yet in the current week. */
  behind: boolean;
}

export interface LeaveRequest {
  id: string;
  startsOn: string;
  endsOn: string;
  reason: string;
  status: LeaveStatus;
  answer: string | null;
  createdAt: string;
}

/** Someone's own hours and leave, latest first. */
export interface MyActivity {
  today: string;
  weeks: DutyWeek[];
  leave: LeaveRequest[];
  onLeaveUntil: string | null;
}

/** Someone's hours and leave, for staff. */
export interface MemberActivity extends MyActivity {
  /** Whether the caller may answer their requests and put them on leave. */
  canManage: boolean;
  /** Where the caller may correct their hours. Null for someone without a department. */
  correctIn: (DepartmentMark | null)[];
}

export interface PersonSummary {
  id: string;
  slug: string;
  name: string;
  imageUrl: string | null;
}

export interface HoursWeek {
  startsOn: string;
  endsOn: string;
  isCurrent: boolean;
  members: {
    member: PersonSummary;
    departments: (DepartmentMark & { callsign: string | null; rank: { name: string } | null })[];
    week: DutyWeek;
    onLeaveUntil: string | null;
    canManage: boolean;
  }[];
}

/** What a week's hours are made of. */
export interface HoursBreakdown {
  /** Split at midnight. `to` is null while they're still on duty. */
  sessions: { day: string; department: DepartmentMark | null; from: string; to: string | null; minutes: number }[];
  corrections: {
    id: string;
    day: string;
    department: DepartmentMark | null;
    minutes: number;
    /** Null, like `by`, for staff looking at their own. */
    reason: string | null;
    by: string | null;
  }[];
}

export interface StaffLeaveRequest extends LeaveRequest {
  member: PersonSummary;
  decidedBy: string | null;
  canManage: boolean;
}

export interface StaffLeave {
  today: string;
  waiting: StaffLeaveRequest[];
  /** On leave now, or soon. */
  current: StaffLeaveRequest[];
  past: StaffLeaveRequest[];
}
