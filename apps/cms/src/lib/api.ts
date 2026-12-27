import { ApiError, type ApiErrorPayload } from "@open8/api-client";
import type {
  AnnouncementStatus,
  AnnouncementVisibility,
  ApplicationFormKind,
  ApplicationFormStatus,
  ApplicationResponseStatus,
  AuditActionType,
  AuditArea,
  BuiltInDatasetKind,
  CadFireEmsConfig,
  CadHistoryConfig,
  CadMapConfig,
  CadModule,
  CadLists,
  CadModuleDefinition,
  CadOption,
  CitationStatus,
  Community,
  CommunityAccessMode,
  CommunityMembership,
  DatasetKind,
  DepartmentTemplate,
  DiscordConnectionStatus,
  DiscordSyncPreviewServer,
  DiscordSyncStatus,
  DocumentStatus,
  DocumentVisibility,
  FieldType,
  FirstClassRecordType,
  HomeSummary,
  HoursBreakdown,
  HoursWeek,
  LeaveRequest,
  MemberActivity,
  MyActivity,
  StaffLeave,
  ImageScope,
  LicenseStatus,
  MemberStatus,
  OwnWarning,
  RecordType,
  StaffWarning,
  StatusCheck,
  WarnablePerson,
  WarrantStatus
} from "@open8/types";

import { env } from "./env";

export { ApiError } from "@open8/api-client";

/** The community's CAD settings. */
export interface CadModuleSettings extends CadLists {
  modules: Record<CadModule, boolean>;
  map: CadMapConfig;
  fireEms: CadFireEmsConfig;
  history: CadHistoryConfig;
}

/** An entry as edited: no key until it's saved. */
export type CadOptionInput = Omit<CadOption, "key" | "removed"> & { key?: string };

/** Partial CAD settings update. */
export interface CadSettingsUpdate extends Partial<Record<keyof CadLists, CadOptionInput[]>> {
  modules?: Partial<Record<CadModule, boolean>>;
  map?: CadMapConfig;
  fireEms?: CadFireEmsConfig;
  history?: CadHistoryConfig;
}

/** CAD settings GET payload: the community's enablement map plus the module catalog. */
export interface CadSettingsResponse {
  settings: CadModuleSettings;
  catalog: CadModuleDefinition[];
  /** The ER:LC map that comes with Open8, whichever map is in use. */
  erlcMap: Pick<CadMapConfig, "imageUrl" | "calibration">;
}

/** Where a player is in the game right now, and the postal the game gives for it. */
export interface MapPlayer {
  robloxId: string;
  name: string;
  x: number;
  z: number;
  postal: string | null;
}

/** Full community record (superset of the shared `Community` type). */
export interface CommunityRecord extends Community {
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  accentColor: string | null;
  discordInviteUrl: string | null;
  erlcServerCode: string | null;
  cadEnabled: boolean;
  radioEnabled: boolean;
  settings: CommunitySettings;
  /** Staff are told when someone's warnings add up to this. */
  warningPointLimit: number | null;
  /** The day hours are counted from each week: 0 is Sunday. */
  weekStartsOn: number;
}

/** Free-form persisted community settings (socials, CAD access). */
export interface CommunitySettings {
  socials?: {
    website?: string;
    twitter?: string;
    youtube?: string;
  };
  cadAccess?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface GiveWarningInput {
  membershipId: string;
  /** Null when it's about the community. */
  departmentId: string | null;
  points: number;
  reason: string;
  /** The last day it counts, or null for always. */
  expiresOn: string | null;
}

/** Backend-derived capabilities for the current viewer of a community. */
export interface CommunityViewer {
  accountId: string;
  isOwner: boolean;
  canUpdate: boolean;
  canReadMembers: boolean;
  canManageMembers: boolean;
  /** Hours and leave, of everyone or of one department. */
  canManageActivity: boolean;
  /** Warnings, of everyone or of one department. */
  canManageWarnings: boolean;
  canReadDepartments: boolean;
  /** At least their own department. */
  canSeeDepartments: boolean;
  canManageDepartments: boolean;
  canManageRanks: boolean;
  canManageDiscord: boolean;
  /** Whether this member can connect the game server and manage its server key. */
  canManageIntegrations: boolean;
  canReadAudit: boolean;
  /** Whether this member can open the owner/admin media library. */
  canManageMedia: boolean;
  /** Whether this member can open the CAD at all (holds cad.access in any scope). */
  canAccessCad: boolean;
  /** Whether this member can open the Radio at all (holds radio.access in any scope). */
  canAccessRadio: boolean;
  /** Whether this member can configure which CAD modules the community runs. */
  canManageCadSettings: boolean;
  canReadSchemas: boolean;
  canManageSchemas: boolean;
  canReadDatasets: boolean;
  canManageDatasets: boolean;
  canReadRecords: boolean;
  canManageRecords: boolean;
  /** Whether this viewer may read every document, including drafts/staff-only. */
  canReadAllDocuments: boolean;
  canManageDocuments: boolean;
  /** Whether this viewer may read every announcement, including drafts/staff-only. */
  canReadAllAnnouncements: boolean;
  canManageAnnouncements: boolean;
  canReadApplications: boolean;
  canManageApplications: boolean;
  /** Departments whose ranks let this viewer build application forms. */
  applicationEditDepartmentIds: string[];
}

/** "View as role" state for the current caller of a community. */
export interface CommunityPreview {
  /** Whether the caller may use "view as role" (the owner or a community admin). */
  canUse: boolean;
  /** The rank id currently being previewed as, or null when not previewing. */
  activeRankId: string | null;
}

export interface CommunityDetail {
  community: CommunityRecord;
  membership: CommunityMembership;
  /** Active members and departments. */
  counts: { members: number; departments: number };
  viewer: CommunityViewer;
  preview: CommunityPreview;
}

/**
 * What any signed-in account may know before joining. Backs the landing a
 * non-member gets: set the site up, join, apply, or find out it's invite-only.
 */
export type PublicCommunity =
  /** Nobody has set the site up yet. */
  | { community: null; canSetUp: boolean; robloxUserId: string | null }
  | {
      community: CommunityProfile;
      /** Whether linking a Discord account does anything here. */
      discordConnected: boolean;
      viewer: PublicViewer;
    };

export interface CommunityProfile {
  name: string;
  shortName: string | null;
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  accessMode: CommunityAccessMode;
  discordInviteUrl: string | null;
}

export interface PublicViewer {
  /** True when the caller already holds an active membership. */
  isMember: boolean;
  membershipStatus: MemberStatus | null;
  /** `application` mode only: caller has a submission still under review. */
  hasPendingApplication: boolean;
}

export interface CreateCommunityInput {
  name: string;
  shortName?: string | null;
  description?: string | null;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  accentColor?: string | null;
  timezone?: string;
  discordInviteUrl?: string | null;
  erlcServerCode?: string | null;
  accessMode?: CommunityAccessMode;
  cadEnabled?: boolean;
  radioEnabled?: boolean;
  settings?: CommunitySettings;
  /** What the site starts with: departments from {@link DepartmentTemplate}s, as renamed. */
  departments?: { template: string; name: string; shortName: string }[];
  /** The department (by template key) and rank the owner takes themselves. */
  owner?: { department: string; rank: string } | null;
}

export type UpdateCommunityInput = Partial<
  Omit<CreateCommunityInput, "departments" | "owner"> & Pick<CommunityRecord, "warningPointLimit" | "weekStartsOn">
>;

/** Platform account fields exposed alongside a membership row. */
export interface MemberAccount {
  id: string;
  displayName: string;
  robloxUserId: string | null;
  robloxUsername: string | null;
  /** Linked Discord identity. Missing for people who may not see it. */
  discordUserId?: string | null;
  discordUsername?: string | null;
  /** Roblox avatar URL from the linked auth user, when available. */
  imageUrl: string | null;
}

/** A community member as returned by the member list/invite endpoints. */
export interface MemberSummary {
  id: string;
  accountId: string;
  /** URL slug, unique within the community. */
  slug: string;
  status: MemberStatus;
  displayName: string | null;
  robloxUserId: string | null;
  robloxUsername: string | null;
  /** Staff-only, so missing for everyone else: these and the two below. */
  notes?: string | null;
  applicationHistory?: Record<string, unknown>[];
  joinedAt: string | null;
  removedAt: string | null;
  removedByAccountId: string | null;
  createdAt: string;
  updatedAt: string;
  account: MemberAccount;
}

/** A members-list row enriched with department chips. */
export interface MemberListItem extends MemberSummary {
  onLeaveUntil: string | null;
  departments: MemberPosting[];
}

/** A department someone serves in, with their callsign and highest rank there. */
export interface MemberPosting {
  id: string;
  name: string;
  shortName: string | null;
  iconUrl: string | null;
  color: string;
  callsign: string | null;
  rank: { id: string; name: string; position: number; iconUrl: string | null } | null;
}

export interface MemberDetail extends MemberSummary {
  onLeaveUntil: string | null;
  departments: {
    assignment: { id: string; callsign: string | null };
    department: {
      id: string;
      name: string;
      shortName: string | null;
      slug: string;
      iconUrl: string | null;
      color: string;
      callsignFormat: string | null;
    };
  }[];
  ranks: {
    assignment: { id: string };
    rank: {
      id: string;
      name: string;
      iconUrl: string | null;
      departmentId: string | null;
      systemKey: string | null;
      isAdmin: boolean;
    };
  }[];
}

/** Something that happened to a member. Rank and department changes are only there for staff. */
export interface MemberHistoryEntry {
  id: string;
  membershipId: string;
  actorAccountId: string | null;
  action: AuditActionType;
  reason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  actor: { id: string; displayName: string } | null;
  rank: { name: string } | null;
  department: { name: string; shortName: string | null; color: string } | null;
}

/** Where new members are put. A rank is one of the department's. */
export interface Placement {
  departmentId?: string | null;
  rankId?: string | null;
}

export interface AddMembersInput extends Placement {
  robloxUsernames: string[];
  notes?: string | null;
}

export interface AddMembersResult {
  /** Members from now on. */
  added: { membershipId: string; name: string }[];
  /** Never signed in here, so they become members when they do. */
  pending: string[];
  problems: { robloxUsername: string; message: string }[];
}

interface PlacedIn {
  department: {
    id: string;
    slug: string;
    name: string;
    shortName: string | null;
    color: string;
    iconUrl: string | null;
  } | null;
  rank: { id: string; name: string; iconUrl: string | null } | null;
}

export interface PendingMember extends PlacedIn {
  id: string;
  robloxUsername: string;
  robloxUserId: string;
  createdAt: string;
  invitedBy: string;
  /** False when whoever invited them may no longer do that, so signing in won't add them. */
  works: boolean;
}

export interface JoinLink extends PlacedIn {
  id: string;
  code: string;
  maxUses: number | null;
  uses: number;
  expiresAt: string | null;
  createdAt: string;
  createdBy: string;
  /** False once it's used up, expired, or its creator lost the right to add people. */
  works: boolean;
}

export interface CreateJoinLinkInput extends Placement {
  maxUses?: number | null;
  expiresInDays?: number | null;
}

/** What someone opening a join link sees before they join. */
export interface JoinLinkPreview extends PlacedIn {
  community: Pick<CommunityProfile, "name" | "description" | "logoUrl" | "bannerUrl">;
  membershipStatus: MemberStatus | null;
}

/** Status-change actions the member API supports. */
export type MemberStatusAction = "suspend" | "remove" | "ban" | "restore";

/** Persisted department settings (free-form key/value bag). */
export interface DepartmentSettings {
  [key: string]: unknown;
}

/** A department row as returned by the list/create/update endpoints. */
export interface Department {
  id: string;
  name: string;
  shortName: string | null;
  /** `#rrggbb`: the plate its short name is shown on. */
  color: string;
  /** URL slug, unique within the community. */
  slug: string;
  /** Callsign template, e.g. "5L-NNN" where each N is an assignable digit. */
  callsignFormat: string | null;
  /** Uploaded icon image (CDN URL). */
  iconUrl: string | null;
  description: string | null;
  settings: DepartmentSettings;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  archivedByAccountId: string | null;
}

/** A department row in the list view, enriched with roster/rank counts. */
export interface DepartmentListItem extends Department {
  memberCount: number;
  rankCount: number;
}

/** An assigned department member with the resolved account and current rank. */
export interface DepartmentMember {
  assignment: { id: string; assignedAt: string; callsign: string | null };
  membership: {
    id: string;
    slug: string;
    status: MemberStatus;
    displayName: string | null;
    robloxUsername: string | null;
  };
  account: {
    id: string;
    displayName: string;
    robloxUsername: string | null;
    robloxUserId: string | null;
    imageUrl: string | null;
  };
  /** The member's active rank within this department, if any. */
  rank: { id: string; name: string; position: number; iconUrl: string | null } | null;
  onLeaveUntil: string | null;
}

export interface DepartmentRank {
  id: string;
  name: string;
  position: number;
  iconUrl: string | null;
}

/** Per-department capabilities for the current viewer (rank-derived). */
export interface DepartmentViewer {
  canManage: boolean;
  canArchive: boolean;
  canManageMembers: boolean;
  canManageRanks: boolean;
}

export interface DepartmentDetail extends Department {
  members: DepartmentMember[];
  ranks: DepartmentRank[];
  viewer: DepartmentViewer;
}

export interface CreateDepartmentInput {
  name: string;
  shortName: string;
  color?: string;
  callsignFormat?: string | null;
  iconUrl?: string | null;
  description?: string | null;
}

export type UpdateDepartmentInput = Partial<CreateDepartmentInput>;

/** A rank row as returned by the list/create/update endpoints. */
export interface Rank {
  id: string;
  departmentId: string | null;
  name: string;
  position: number;
  /** Uploaded icon image (CDN URL) — rank insignia. */
  iconUrl: string | null;
  /** Permission keys this rank grants to its members, scoped to the department. */
  permissions: string[];
  /** Administrator rank: grants every permission its scope allows. */
  isAdmin: boolean;
  /** On-duty minutes it asks for each week, or null for none. */
  weeklyMinutes: number | null;
  /** Non-deletable system community rank: "owner" or "everyone"; null otherwise. */
  systemKey: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  archivedByAccountId: string | null;
}

/** A rank in a list, with what the viewer may do with it. */
export interface ListedRank extends Rank {
  /** They may put someone on it. */
  canGive: boolean;
  /** They may change, move or delete it. */
  canManage: boolean;
}

export interface RankList {
  ranks: ListedRank[];
  /** The permissions the viewer has, and so may put on a rank here. */
  grantable: string[];
}

/** A member holding a rank, with the resolved membership and account. */
export interface RankMemberAssignment {
  assignment: { id: string; assignedAt: string };
  membership: {
    id: string;
    slug: string;
    status: MemberStatus;
    displayName: string | null;
    robloxUsername: string | null;
  };
  account: {
    id: string;
    displayName: string;
    robloxUsername: string | null;
    robloxUserId: string | null;
    imageUrl: string | null;
  };
}

export interface RankDetail extends Rank {
  members: RankMemberAssignment[];
}

export interface CreateRankInput {
  name: string;
  departmentId?: string | null;
  iconUrl?: string | null;
  permissions?: string[];
  isAdmin?: boolean;
  weeklyMinutes?: number | null;
}

export interface CorrectHoursInput {
  day: string;
  /** Negative to take time off. */
  minutes: number;
  reason: string;
  departmentId: string | null;
}

export interface LeaveInput {
  startsOn: string;
  endsOn: string;
  reason: string;
}

export type UpdateRankInput = Partial<CreateRankInput>;

/** A single rank position entry for the reorder endpoint. */
export interface RankOrderItem {
  rankId: string;
  position: number;
}

// --- custom-field schema engine + datasets -------------------

/** One option in a `select` field's config. */
export interface SelectOption {
  value: string;
  label: string;
}

/** One auto-fill rule on a `lookup` field: dataset field key → record field key. */
export interface AutoFillRule {
  from: string;
  to: string;
}

/** A custom field definition. `config` is type-specific (see field-config helpers). */
export interface FieldDefinition {
  id: string;
  recordType: RecordType;
  targetId: string | null;
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  helpText: string | null;
  config: Record<string, unknown>;
  position: number;
  /** Seeded default field (e.g. a built-in dataset core) that can't be deleted. */
  system: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFieldInput {
  label: string;
  type: FieldType;
  required?: boolean;
  helpText?: string | null;
  config?: Record<string, unknown>;
}

export interface UpdateFieldInput {
  label?: string;
  required?: boolean;
  helpText?: string | null;
  config?: Record<string, unknown>;
}

export interface Dataset {
  id: string;
  kind: DatasetKind;
  name: string;
  slug: string;
  description: string | null;
  /** Which field labels an entry in lookup dropdowns; null ⇒ first filled field. */
  labelFieldKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DatasetListItem extends Dataset {
  entryCount: number;
}

export interface DatasetEntry {
  id: string;
  datasetId: string;
  values: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/** A dataset with its field schema and entries (the standalone-view payload). */
export interface DatasetDetail extends Dataset {
  fields: FieldDefinition[];
  entries: DatasetEntry[];
}

export interface CreateDatasetInput {
  kind: DatasetKind;
  name: string;
  description?: string | null;
}

export interface UpdateDatasetInput {
  name?: string;
  description?: string | null;
  labelFieldKey?: string | null;
}

// --- starter templates -------------------------------------------

export type TemplateCategory = "record_fields" | "license_type" | "dataset";

/** A field within a template: engine config plus an optional lookup binding by dataset kind. */
export interface TemplateFieldPreview {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  helpText?: string;
  config?: Record<string, unknown>;
  lookup?: { datasetKind: BuiltInDatasetKind; autoFill?: AutoFillRule[] };
}

export interface RecordFieldsTemplate {
  category: "record_fields";
  key: string;
  version: number;
  name: string;
  description: string;
  recordType: FirstClassRecordType;
  fields: TemplateFieldPreview[];
}

export interface LicenseTypeTemplate {
  category: "license_type";
  key: string;
  version: number;
  name: string;
  description: string;
  licenseDescription: string | null;
  fields: TemplateFieldPreview[];
}

export interface DatasetTemplate {
  category: "dataset";
  key: string;
  version: number;
  name: string;
  description: string;
  datasetKind: BuiltInDatasetKind;
  dedupeKey: string;
  entries: Record<string, unknown>[];
}

export type Template = RecordFieldsTemplate | LicenseTypeTemplate | DatasetTemplate;

/** The outcome of applying a template, branched by category for follow-up navigation. */
export interface ApplyTemplateResult {
  category: TemplateCategory;
  seeded: number;
  skipped: number;
  recordType?: FirstClassRecordType;
  licenseType?: { id: string; slug: string; name: string };
  dataset?: { id: string; slug: string; name: string; kind: DatasetKind };
}

// --- civilian records: characters, vehicles, licenses, records ---

/** A character summary embedded on vehicles, licenses, and records. */
export interface CharacterRef {
  id: string;
  displayName: string;
  membershipId: string;
}

/** An in-character person owned by a member: fixed core + custom field values. */
/** The character's owner, embedded by the API (no roster fetch, no permission gate). */
export interface CharacterOwner {
  membershipId: string;
  slug: string | null;
  status: string;
  displayName: string;
  robloxUsername: string | null;
  imageUrl: string | null;
}

export interface Character {
  id: string;
  membershipId: string;
  owner: CharacterOwner | null;
  displayName: string;
  idPhotoUrl: string | null;
  values: Record<string, unknown>;
  createdByAccountId: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

/** List/detail payloads carry the character schema's fields alongside the data. */
export interface CharacterListResponse {
  characters: Character[];
  fields: FieldDefinition[];
}

export interface CharacterResponse {
  character: Character;
  fields: FieldDefinition[];
}

export interface CreateCharacterInput {
  displayName: string;
  idPhotoUrl?: string | null;
  /** Staff only: register on behalf of another member; defaults to self. */
  membershipId?: string;
  values?: Record<string, unknown>;
}

export interface UpdateCharacterInput {
  displayName?: string;
  idPhotoUrl?: string | null;
  values?: Record<string, unknown>;
}

/** A vehicle owned by a character: fixed core (plate) + custom field values. */
export interface Vehicle {
  id: string;
  characterId: string;
  plate: string;
  values: Record<string, unknown>;
  createdByAccountId: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  character: CharacterRef;
}

export interface VehicleListResponse {
  vehicles: Vehicle[];
  fields: FieldDefinition[];
}

export interface VehicleResponse {
  vehicle: Vehicle;
  fields: FieldDefinition[];
}

export interface CreateVehicleInput {
  characterId: string;
  plate: string;
  values?: Record<string, unknown>;
}

export interface UpdateVehicleInput {
  plate?: string;
  values?: Record<string, unknown>;
}

/** An owner-defined license type (Driver, CCW, …); the type itself is authored. */
export interface LicenseType {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  /** How many custom fields this type captures (list payload only). */
  fieldCount?: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

/** A license type with its own custom field schema (detail payload). */
export interface LicenseTypeDetail extends LicenseType {
  fields: FieldDefinition[];
}

export interface CreateLicenseTypeInput {
  name: string;
  description?: string | null;
}

export interface UpdateLicenseTypeInput {
  name?: string;
  description?: string | null;
}

/** A license of some type issued to / held by a character. */
export interface License {
  id: string;
  licenseTypeId: string;
  characterId: string;
  status: LicenseStatus;
  values: Record<string, unknown>;
  issuedByAccountId: string | null;
  issuedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedByAccountId: string | null;
  createdAt: string;
  updatedAt: string;
  licenseTypeName: string;
  character: CharacterRef;
}

export interface LicenseResponse {
  license: License;
  fields: FieldDefinition[];
}

export interface IssueLicenseInput {
  licenseTypeId: string;
  characterId: string;
  /** A license opens active or suspended; other states come later via edit/revoke. */
  status?: Extract<LicenseStatus, "active" | "suspended">;
  expiresAt?: string | null;
  values?: Record<string, unknown>;
}

export interface UpdateLicenseInput {
  status?: Exclude<LicenseStatus, "revoked">;
  expiresAt?: string | null;
  values?: Record<string, unknown>;
}

/** The first-class civilian record types served by the records route. */
export type CivilianRecordType = "citation" | "warrant" | "arrest";

/** A status that can appear on a record (citations/warrants; arrests have none). */
export type RecordStatus = CitationStatus | WarrantStatus;

/** A citation / warrant / arrest against a subject character. */
export interface CivilianRecord {
  id: string;
  recordType: CivilianRecordType;
  characterId: string;
  status: string | null;
  occurredAt: string;
  issuedByAccountId: string | null;
  values: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  character: CharacterRef;
}

export interface RecordListResponse {
  records: CivilianRecord[];
  fields: FieldDefinition[];
}

export interface RecordResponse {
  record: CivilianRecord;
  fields: FieldDefinition[];
}

export interface CreateRecordInput {
  characterId: string;
  status?: string;
  occurredAt?: string;
  values?: Record<string, unknown>;
}

export interface UpdateRecordInput {
  status?: string;
  occurredAt?: string;
  values?: Record<string, unknown>;
}

// --- applications ----------------------------------------------------------

export interface ApplicationForm {
  id: string;
  kind: ApplicationFormKind;
  title: string;
  slug: string;
  description: string | null;
  targetDepartmentId: string | null;
  status: ApplicationFormStatus;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

/** The department a form recruits into. */
export type TargetDepartment = Pick<Department, "name" | "shortName" | "color" | "iconUrl">;

export interface ApplicationFormListItem extends ApplicationForm {
  targetDepartment: TargetDepartment | null;
}

/** A form with its question schema (detail payload). */
export interface ApplicationFormDetail extends ApplicationForm {
  fields: FieldDefinition[];
  /** Whether the current viewer may edit this form (set by the form-detail endpoint). */
  canEdit?: boolean;
}

export interface CreateApplicationFormInput {
  kind: ApplicationFormKind;
  title: string;
  description?: string | null;
  targetDepartmentId?: string | null;
  status?: ApplicationFormStatus;
}

export interface UpdateApplicationFormInput {
  kind?: ApplicationFormKind;
  title?: string;
  description?: string | null;
  targetDepartmentId?: string | null;
  status?: ApplicationFormStatus;
}

/** Applicant (or actor) account summary shown alongside a response. */
export interface ApplicantRef {
  id: string;
  displayName: string;
  robloxUserId: string | null;
  robloxUsername: string | null;
  imageUrl: string | null;
}

export interface ApplicationResponseRow {
  id: string;
  formId: string;
  applicantAccountId: string;
  status: ApplicationResponseStatus;
  values: Record<string, unknown>;
  submittedAt: string;
  decidedByAccountId: string | null;
  decidedAt: string | null;
  resultMembershipId: string | null;
  /** The last message staff sent the applicant. */
  applicantMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationResponse extends ApplicationResponseRow {
  applicant: ApplicantRef;
}

export interface ApplicationResponseListItem extends ApplicationResponse {
  form: {
    id: string;
    title: string;
    kind: ApplicationFormKind;
    targetDepartment: TargetDepartment | null;
  };
}

export interface ApplicationResponseEvent {
  id: string;
  responseId: string;
  actorAccountId: string | null;
  type: "note" | "status_changed" | "interview" | "decision";
  body: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  actor: ApplicantRef | null;
}

export interface ApplicationResponseDetail {
  response: ApplicationResponseRow & {
    applicant: ApplicantRef & {
      /** Whether a message can reach them on Discord. */
      hasDiscord: boolean;
      /** Their place in the community, for viewers who may see members. */
      membership: { slug: string; status: MemberStatus } | null;
    };
  };
  form: ApplicationFormDetail;
  events: ApplicationResponseEvent[];
  /** Whether the current viewer may decide on this response (per-form review). */
  canReview: boolean;
  /** Whether they may also give the applicant a rank while accepting. */
  canAssignRank: boolean;
}

/** `message` goes to the applicant. The other text stays with staff. */
export interface AcceptApplicationInput {
  rankId?: string;
  reason?: string;
  message?: string;
}

export interface DenyApplicationInput {
  reason?: string;
  message?: string;
}

export interface ApplicationStatusInput {
  status: "under_review" | "interview";
  message?: string;
}

/** Applicant-facing summary of an open form a viewer may apply to. */
export interface ApplyFormSummary {
  id: string;
  slug: string;
  kind: ApplicationFormKind;
  title: string;
  description: string | null;
  targetDepartment: TargetDepartment | null;
}

export interface ApplyFormsResponse {
  community: { name: string; accessMode: CommunityAccessMode };
  forms: ApplyFormSummary[];
}

export interface ApplyFormDetail {
  id: string;
  slug: string;
  kind: ApplicationFormKind;
  title: string;
  description: string | null;
  fields: FieldDefinition[];
}

export interface MyApplication {
  id: string;
  status: ApplicationResponseStatus;
  submittedAt: string;
  decidedAt: string | null;
  /** What staff wrote to the applicant. */
  message: string | null;
  form: { id: string; title: string; kind: ApplicationFormKind };
}

// --- documents & policies --------------------------------------------------

/** A document row without its body (list payload). */
export interface DocumentRow {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  status: DocumentStatus;
  visibility: DocumentVisibility;
  /** Target department when visibility is `department`. */
  departmentId: string | null;
  /** Rank ids allowed to read when visibility is `rank`. */
  visibleRankIds: string[];
  currentVersion: number;
  createdByAccountId: string | null;
  updatedByAccountId: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  archivedByAccountId: string | null;
}

export interface DocumentListItem extends DocumentRow {
  updatedBy: ApplicantRef | null;
}

/** A document with its full body and resolved author/editor (detail payload). */
export interface DocumentDetail extends DocumentRow {
  body: string;
  createdBy: ApplicantRef | null;
  updatedBy: ApplicantRef | null;
  /** Whether the current viewer may edit this document. */
  canManage: boolean;
}

/** A point-in-time content snapshot of a document. */
export interface DocumentVersion {
  id: string;
  documentId: string;
  version: number;
  title: string;
  summary: string | null;
  body: string;
  editedByAccountId: string | null;
  createdAt: string;
  editedBy: ApplicantRef | null;
}

export interface CreateDocumentInput {
  title: string;
  summary?: string | null;
  body?: string;
  status?: DocumentStatus;
  visibility?: DocumentVisibility;
  departmentId?: string | null;
  visibleRankIds?: string[];
}

export type UpdateDocumentInput = Partial<CreateDocumentInput>;

/** Targeting options for the document editor (departments + non-system ranks). */
export interface DocumentAudienceOptions {
  departments: {
    id: string;
    name: string;
    shortName: string | null;
    color: string;
    iconUrl: string | null;
  }[];
  ranks: {
    id: string;
    name: string;
    iconUrl: string | null;
    departmentId: string | null;
    departmentName: string | null;
  }[];
}

// --- announcements ---------------------------------------------------------

/** An announcement row without its body (list payload). */
export interface AnnouncementRow {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  status: AnnouncementStatus;
  pinned: boolean;
  publishedAt: string | null;
  visibility: AnnouncementVisibility;
  /** Target department when visibility is `department`. */
  departmentId: string | null;
  /** Rank ids allowed to read when visibility is `rank`. */
  visibleRankIds: string[];
  createdByAccountId: string | null;
  updatedByAccountId: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  archivedByAccountId: string | null;
}

export interface AnnouncementListItem extends AnnouncementRow {
  body: string;
  createdBy: ApplicantRef | null;
  updatedBy: ApplicantRef | null;
}

/** An announcement with its full body and resolved author/editor (detail payload). */
export interface AnnouncementDetail extends AnnouncementRow {
  body: string;
  createdBy: ApplicantRef | null;
  updatedBy: ApplicantRef | null;
  /** Whether the current viewer may edit this announcement. */
  canManage: boolean;
}

export interface CreateAnnouncementInput {
  title: string;
  summary?: string | null;
  body?: string;
  status?: AnnouncementStatus;
  pinned?: boolean;
  visibility?: AnnouncementVisibility;
  departmentId?: string | null;
  visibleRankIds?: string[];
}

export type UpdateAnnouncementInput = Partial<CreateAnnouncementInput>;

/** Targeting options for the announcement editor (departments + non-system ranks). */
export type AnnouncementAudienceOptions = DocumentAudienceOptions;

// --- audit log -------------------------------------------------------------

/** A single recorded audit event with its resolved actor. */
export interface AuditLogEntry {
  id: string;
  actorAccountId: string | null;
  area: AuditArea;
  action: AuditActionType;
  objectType: string;
  objectId: string | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  /** Without a membership when they never joined. */
  actor: (ApplicantRef & { membershipId: string | null }) | null;
}

/** What something in the audit log is called, and the page that shows it. */
export interface AuditName {
  name: string;
  /** Missing when it has no page, or was deleted. */
  page?: {
    type:
      | "member"
      | "character"
      | "department"
      | "document"
      | "announcement"
      | "form"
      | "application"
      | "list"
      | "license";
    id: string;
    /** An application's page is under its form's. */
    formId?: string;
  };
}

/** Filters for the audit log; all optional and combined with AND. */
export interface AuditLogQuery {
  actorId?: string;
  area?: AuditArea;
  action?: AuditActionType;
  /** Matches people and things by name. */
  q?: string;
  /** Actions whose wording matches `q`. */
  qActions?: AuditActionType[];
  /** Only what's about this, or mentions it (used for deep-links). */
  objectId?: string;
  /** Inclusive date boundaries (YYYY-MM-DD). */
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

/** A page of audit entries plus the total matching the active filters. */
export interface AuditLogPage {
  entries: AuditLogEntry[];
  /** What the things in these entries are called today, by id. */
  names: Record<string, AuditName>;
  total: number;
  limit: number;
  offset: number;
}

/** Everyone who did something in the log. */
export interface AuditLogFilterOptions {
  actors: ApplicantRef[];
}

// --- Discord integration ---------------------------------------------------

/** Live status of the bot in a connected guild. */
export interface DiscordGuildStatus {
  inGuild: boolean;
  guildName: string | null;
  canManageRoles: boolean;
  configured: boolean;
}

/** One connected Discord server, with its live status. A community can have many. */
export interface DiscordConnection {
  id: string;
  guildId: string;
  guildName: string | null;
  status: DiscordConnectionStatus;
  botPermissionsOk: boolean;
  settings: {
    nicknameSync?: boolean;
    /** Channel that receives published announcements (null/absent = off). */
    announcementChannelId?: string | null;
    /** Channel that receives member/application activity (null/absent = off). */
    logChannelId?: string | null;
    /** Channel that receives CAD activity (null/absent = off). */
    cadLogChannelId?: string | null;
    /** Which CAD categories to log: duty, calls, bolos, records. */
    cadLogEvents?: string[];
    [key: string]: unknown;
  };
  lastError: string | null;
  lastSyncedAt: string | null;
  connectedAt: string;
  /** Live status from the bot (null when the lookup failed). */
  liveStatus?: DiscordGuildStatus | null;
}

export interface DiscordConnectionResponse {
  /** Whether the platform Discord app id is configured at all. */
  appConfigured: boolean;
  connections: DiscordConnection[];
}

/** An assignable guild role for the mapping pickers. */
export interface DiscordRoleOption {
  id: string;
  name: string;
  color: number;
  position: number;
}

/** A postable guild text channel for the notification pickers. */
export interface DiscordChannelOption {
  id: string;
  name: string;
  parentName: string | null;
  position: number;
}

/** Partial settings patch — only the provided keys change. */
export interface DiscordConnectionSettingsPatch {
  nicknameSync?: boolean;
  announcementChannelId?: string | null;
  logChannelId?: string | null;
  cadLogChannelId?: string | null;
  cadLogEvents?: string[];
}

/** What a role mapping targets. */
export type DiscordMappingSubject = "rank" | "department";
/** For a rank subject: only that rank, or that rank and everyone above/below it. */
export type DiscordMappingDirection = "exact" | "above" | "below";

/** A role mapping: a rank (optionally and-above/below) or whole department → a role in one server. */
export interface DiscordRoleMapping {
  id: string;
  connectionId: string;
  guildName: string | null;
  subjectType: DiscordMappingSubject;
  subjectId: string;
  direction: DiscordMappingDirection;
  /** Display name incl. an "& above"/"& below" suffix for threshold rules. */
  subjectName: string;
  /** For a rank subject: its department id (null = community rank). Null for department subjects. */
  subjectDepartmentId: string | null;
  discordRoleId: string;
  discordRoleName: string | null;
  /** False until staff review and confirm a sync that includes it. */
  applied: boolean;
}

/** One CMS side of a bulk mapping: a rank (with direction) or a whole department. */
export interface DiscordMappingTarget {
  subjectType: DiscordMappingSubject;
  subjectId: string;
  direction: DiscordMappingDirection;
}

/** Bulk create: every target × every role becomes a mapping in the chosen server. */
export interface CreateDiscordMappingsInput {
  connectionId: string;
  targets: DiscordMappingTarget[];
  discordRoleIds: string[];
}

/** A recent sync activity/error entry. */
export interface DiscordSyncEvent {
  id: string;
  connectionId: string | null;
  membershipId: string | null;
  kind: string;
  status: DiscordSyncStatus;
  detail: string | null;
  error: string | null;
  createdAt: string;
}

/** Per-member, per-server sync status (member profile). */
export interface DiscordMemberState {
  id: string;
  connectionId: string;
  membershipId: string;
  guildName: string | null;
  lastStatus: DiscordSyncStatus;
  lastError: string | null;
  syncedRoleIds: string[];
  lastSyncedAt: string | null;
}

export interface CurrentUser {
  user: { id: string; name: string; email: string | null; image?: string | null };
  account: { id: string; displayName: string; email: string | null };
}

/**
 * The rank id the user is previewing the community "as", or null. Held at module
 * scope so the request wrapper can attach it to every API call; the ViewAs
 * provider is the single writer via {@link setViewAsRank}.
 */
let viewAsRankId: string | null = null;

/** Set (or clear) the rank the API should preview "as" on subsequent requests. */
export function setViewAsRank(rankId: string | null) {
  viewAsRankId = rankId;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${env.apiUrl}${path}`, {
    credentials: "include",
    ...options,
    headers: {
      ...(options?.body ? { "content-type": "application/json" } : {}),
      ...(viewAsRankId ? { "x-open8-view-as": viewAsRankId } : {}),
      ...options?.headers
    }
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

async function toApiError(response: Response) {
  try {
    const payload = (await response.json()) as ApiErrorPayload;
    if (payload?.error?.code && payload.error.message) {
      return new ApiError(response.status, payload);
    }
  } catch {
    // Non-JSON error body — fall through to a generic error.
  }

  return new ApiError(response.status, {
    error: {
      code: "internal_error",
      message: `Request failed with status ${response.status}`
    }
  });
}

/** Upload an image to the CDN service and return its public URL. */
async function uploadImageDetailed(file: File): Promise<{ url: string; key: string }> {
  const form = new FormData();
  form.append("file", file);

  const response = await fetch(`${env.cdnUrl}/v1/images`, {
    method: "POST",
    credentials: "include",
    body: form
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  const data = (await response.json()) as { url: string; key: string };
  return { url: data.url, key: data.key };
}

async function uploadImage(file: File): Promise<string> {
  return (await uploadImageDetailed(file)).url;
}

/** A reusable community image or platform default returned by the scoped picker. */
export interface ScopedImage {
  id: string;
  scope: ImageScope;
  url: string;
  label: string | null;
  width: number | null;
  height: number | null;
  createdAt: string;
}

export interface ScopedDefault {
  id: string;
  label: string;
  url: string;
  purposes: ImageScope[];
  width: number | null;
  height: number | null;
  metadata: Record<string, unknown>;
}

/** A media-library row (admin view), including sensitive images and their context. */
export interface MediaLibraryImage {
  id: string;
  scope: ImageScope;
  url: string;
  label: string | null;
  width: number | null;
  height: number | null;
  sensitive: boolean;
  uploadedBy: { accountId: string; displayName: string | null } | null;
  subjectType: string | null;
  subjectId: string | null;
  subjectLabel: string | null;
  fieldKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RegisterImageInput {
  scope: ImageScope;
  url: string;
  cdnKey?: string | null;
  label?: string | null;
  width?: number | null;
  height?: number | null;
  subjectType?: string | null;
  subjectId?: string | null;
  fieldKey?: string | null;
}

export const api = {
  getCurrentUser: () => request<CurrentUser>("/v1/me"),

  uploadImage,
  uploadImageDetailed,

  // --- Media library ---
  listScopedImages: (scope: ImageScope) =>
    request<{ images: ScopedImage[]; defaults: ScopedDefault[] }>(
      `/v1/images?scope=${encodeURIComponent(scope)}`
    ),

  /** Copy a member's Roblox headshot into our CDN and return the stored URL. */
  importRobloxAvatar: (membershipId: string) =>
    request<{ url: string; cdnKey: string | null }>(
      "/v1/images/roblox-avatar",
      { method: "POST", body: JSON.stringify({ membershipId }) }
    ),

  registerScopedImage: (input: RegisterImageInput) =>
    request<{ image: ScopedImage }>("/v1/images", {
      method: "POST",
      body: JSON.stringify(input)
    }),

  getMediaLibrary: (params: { scope?: ImageScope; q?: string; page?: number } = {}) => {
    const search = new URLSearchParams();
    if (params.scope) search.set("scope", params.scope);
    if (params.q) search.set("q", params.q);
    if (params.page) search.set("page", String(params.page));
    const qs = search.toString();
    return request<{
      images: MediaLibraryImage[];
      total: number;
      page: number;
      pageSize: number;
      defaults: ScopedDefault[];
    }>(`/v1/media-library${qs ? `?${qs}` : ""}`);
  },

  updateScopedImage: (imageId: string, input: { label?: string | null; scope?: ImageScope }) =>
    request<{ image: ScopedImage }>(`/v1/images/${imageId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }),

  archiveScopedImage: (imageId: string) =>
    request<{ ok: true }>(`/v1/images/${imageId}`, {
      method: "DELETE"
    }),

  getCommunity: () => request<CommunityDetail>("/v1/community"),

  getPublicCommunity: () => request<PublicCommunity>("/v1/community/public"),

  createCommunity: (input: CreateCommunityInput) =>
    request<{ community: CommunityRecord; membership: CommunityMembership }>("/v1/community", {
      method: "POST",
      body: JSON.stringify(input)
    }),

  listDepartmentTemplates: () =>
    request<{ departments: DepartmentTemplate[] }>("/v1/department-templates").then(
      (res) => res.departments
    ),

  getHome: () => request<HomeSummary>("/v1/home"),

  getMyActivity: () => request<MyActivity>("/v1/my-activity"),

  /** Everyone's hours in the week a day is in, or this week. */
  getHours: (week?: string) => request<HoursWeek>(`/v1/hours${week ? `?week=${week}` : ""}`),

  getMemberActivity: (membershipId: string) =>
    request<MemberActivity>(`/v1/members/${membershipId}/activity`),

  getHoursBreakdown: (membershipId: string, week: string) =>
    request<HoursBreakdown>(`/v1/members/${membershipId}/hours/${week}`),

  correctHours: (membershipId: string, input: CorrectHoursInput) =>
    request<{ id: string }>(`/v1/members/${membershipId}/hours`, {
      method: "POST",
      body: JSON.stringify(input)
    }),

  getLeave: () => request<StaffLeave>("/v1/leave"),

  /** Ask for leave, or put a member on it. */
  addLeave: (membershipId: string | null, input: LeaveInput) =>
    request<{ leave: LeaveRequest }>(membershipId ? `/v1/members/${membershipId}/leave` : "/v1/leave", {
      method: "POST",
      body: JSON.stringify(input)
    }),

  answerLeave: (leaveId: string, decision: "approve" | "deny", answer: string) =>
    request<{ leave: LeaveRequest }>(`/v1/leave/${leaveId}/${decision}`, {
      method: "POST",
      body: JSON.stringify({ answer: answer || null })
    }),

  cancelLeave: (leaveId: string) =>
    request<{ leave: LeaveRequest }>(`/v1/leave/${leaveId}/cancel`, { method: "POST" }),

  updateCommunity: (input: UpdateCommunityInput) =>
    request<{ community: CommunityRecord }>("/v1/community", {
      method: "PATCH",
      body: JSON.stringify(input)
    }),

  listMembers: (params: { status?: MemberStatus; search?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.status) query.set("status", params.status);
    if (params.search) query.set("search", params.search);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<{ members: MemberListItem[] }>(
      `/v1/members${suffix}`
    ).then((res) => res.members);
  },

  getMember: (membershipId: string) =>
    request<{ member: MemberDetail }>(`/v1/members/${membershipId}`).then((res) => res.member),

  getMemberHistory: (membershipId: string) =>
    request<{ history: MemberHistoryEntry[] }>(
      `/v1/members/${membershipId}/history`
    ).then((res) => res.history),

  addMembers: (input: AddMembersInput) =>
    request<AddMembersResult>("/v1/members/add", { method: "POST", body: JSON.stringify(input) }),

  listWarnings: (offset: number) =>
    request<{ appeals: StaffWarning[]; warnings: StaffWarning[]; total: number; pointLimit: number | null }>(
      `/v1/warnings?offset=${offset}`
    ),

  getMemberWarnings: (membershipId: string) =>
    request<{ warnings: StaffWarning[]; points: number; pointLimit: number | null; canGive: boolean }>(
      `/v1/members/${membershipId}/warnings`
    ),

  listWarnablePeople: () =>
    request<{ people: WarnablePerson[]; departments: { id: string; name: string }[] }>("/v1/warnings/people"),

  listOwnWarnings: () => request<{ warnings: OwnWarning[] }>("/v1/my-warnings").then((res) => res.warnings),

  giveWarning: (input: GiveWarningInput) =>
    request<{ id: string }>("/v1/warnings", { method: "POST", body: JSON.stringify(input) }),

  withdrawWarning: (id: string, reason: string) =>
    request<{ ok: true }>(`/v1/warnings/${id}/withdraw`, { method: "POST", body: JSON.stringify({ reason }) }),

  appealWarning: (id: string, appeal: string) =>
    request<{ ok: true }>(`/v1/warnings/${id}/appeal`, { method: "POST", body: JSON.stringify({ appeal }) }),

  answerAppeal: (id: string, decision: "accept" | "deny", answer: string) =>
    request<{ ok: true }>(`/v1/warnings/${id}/appeal/${decision}`, {
      method: "POST",
      body: JSON.stringify({ answer: answer || null })
    }),

  listPendingMembers: () =>
    request<{ members: PendingMember[] }>("/v1/pending-members").then((res) => res.members),

  cancelPendingMember: (id: string) =>
    request<{ ok: true }>(`/v1/pending-members/${id}`, { method: "DELETE" }),

  listJoinLinks: () =>
    request<{ links: JoinLink[] }>("/v1/join-links").then((res) => res.links),

  createJoinLink: (input: CreateJoinLinkInput) =>
    request<{ link: { id: string; code: string } }>("/v1/join-links", {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.link),

  revokeJoinLink: (id: string) =>
    request<{ ok: true }>(`/v1/join-links/${id}`, { method: "DELETE" }),

  getJoinLink: (code: string) =>
    request<JoinLinkPreview>(`/v1/join/${encodeURIComponent(code)}`),

  /** Become a member: with a join link's code, or without one where the community is public. */
  joinCommunity: (code?: string) =>
    request<{ member: { id: string; slug: string; status: MemberStatus } }>("/v1/join", {
      method: "POST",
      body: JSON.stringify(code ? { code } : {})
    }).then((res) => res.member),

  /** An open form for joining, with common questions already in it. */
  createStarterForm: () =>
    request<{ form: ApplicationForm }>("/v1/applications/starter", { method: "POST" }).then(
      (res) => res.form
    ),

  changeMemberStatus: (membershipId: string, action: MemberStatusAction, reason?: string) =>
    request<{ member: CommunityMembership }>(
      `/v1/members/${membershipId}/${action}`,
      { method: "POST", body: JSON.stringify(reason ? { reason } : {}) }
    ).then((res) => res.member),

  updateMemberNotes: (membershipId: string, notes: string | null, reason?: string) =>
    request<{ member: CommunityMembership }>(
      `/v1/members/${membershipId}/notes`,
      { method: "PATCH", body: JSON.stringify({ notes, ...(reason ? { reason } : {}) }) }
    ).then((res) => res.member),

  listDepartments: () =>
    request<{ departments: DepartmentListItem[] }>("/v1/departments").then(
      (res) => res.departments
    ),

  getDepartment: (departmentId: string) =>
    request<{ department: DepartmentDetail }>(
      `/v1/departments/${departmentId}`
    ).then((res) => res.department),

  createDepartment: (input: CreateDepartmentInput) =>
    request<{ department: Department }>("/v1/departments", {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.department),

  updateDepartment: (departmentId: string, input: UpdateDepartmentInput) =>
    request<{ department: Department }>(
      `/v1/departments/${departmentId}`,
      { method: "PATCH", body: JSON.stringify(input) }
    ).then((res) => res.department),

  archiveDepartment: (departmentId: string, reason?: string) =>
    request<{ department: Department }>(
      `/v1/departments/${departmentId}/archive`,
      { method: "POST", body: JSON.stringify(reason ? { reason } : {}) }
    ).then((res) => res.department),

  assignDepartmentMember: (departmentId: string, membershipId: string, reason?: string) =>
    request<unknown>(
      `/v1/departments/${departmentId}/members/${membershipId}`,
      { method: "POST", body: JSON.stringify(reason ? { reason } : {}) }
    ),

  removeDepartmentMember: (departmentId: string, membershipId: string, reason?: string) =>
    request<unknown>(
      `/v1/departments/${departmentId}/members/${membershipId}`,
      { method: "DELETE", body: JSON.stringify(reason ? { reason } : {}) }
    ),

  setDepartmentMemberCallsign: (
    departmentId: string,
    membershipId: string,
    callsign: string | null
  ) =>
    request<unknown>(
      `/v1/departments/${departmentId}/members/${membershipId}/callsign`,
      { method: "PATCH", body: JSON.stringify({ callsign }) }
    ),

  listRanks: (departmentId?: string) => {
    const suffix = departmentId ? `?departmentId=${encodeURIComponent(departmentId)}` : "";
    return request<RankList>(`/v1/ranks${suffix}`);
  },

  getRank: (rankId: string) =>
    request<{ rank: RankDetail }>(`/v1/ranks/${rankId}`).then((res) => res.rank),

  createRank: (input: CreateRankInput) =>
    request<{ rank: Rank }>("/v1/ranks", {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.rank),

  updateRank: (rankId: string, input: UpdateRankInput) =>
    request<{ rank: Rank }>(`/v1/ranks/${rankId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }).then((res) => res.rank),

  reorderRanks: (ranks: RankOrderItem[], reason?: string) =>
    request<{ ranks: Rank[] }>("/v1/ranks/reorder", {
      method: "POST",
      body: JSON.stringify({ ranks, ...(reason ? { reason } : {}) })
    }).then((res) => res.ranks),

  deleteRank: (rankId: string) =>
    request<{ ok: true }>(`/v1/ranks/${rankId}`, { method: "DELETE" }),

  promoteRankMember: (rankId: string, membershipId: string, reason?: string) =>
    request<unknown>(
      `/v1/ranks/${rankId}/promote/${membershipId}`,
      { method: "POST", body: JSON.stringify(reason ? { reason } : {}) }
    ),

  demoteRankMember: (rankId: string, membershipId: string, reason?: string) =>
    request<unknown>(
      `/v1/ranks/${rankId}/demote/${membershipId}`,
      { method: "POST", body: JSON.stringify(reason ? { reason } : {}) }
    ),

  // --- record-type field schemas -------------------------------------------

  listRecordFields: (recordType: FirstClassRecordType) =>
    request<{ fields: FieldDefinition[] }>(
      `/v1/record-schemas/${recordType}`
    ).then((res) => res.fields),

  createRecordField: (recordType: FirstClassRecordType, input: CreateFieldInput) =>
    request<{ field: FieldDefinition }>(
      `/v1/record-schemas/${recordType}/fields`,
      { method: "POST", body: JSON.stringify(input) }
    ).then((res) => res.field),

  updateRecordField: (recordType: FirstClassRecordType, fieldId: string, input: UpdateFieldInput) =>
    request<{ field: FieldDefinition }>(
      `/v1/record-schemas/${recordType}/fields/${fieldId}`,
      { method: "PATCH", body: JSON.stringify(input) }
    ).then((res) => res.field),

  deleteRecordField: (recordType: FirstClassRecordType, fieldId: string) =>
    request<{ ok: true }>(
      `/v1/record-schemas/${recordType}/fields/${fieldId}`,
      { method: "DELETE" }
    ),

  reorderRecordFields: (recordType: FirstClassRecordType, order: string[]) =>
    request<{ fields: FieldDefinition[] }>(
      `/v1/record-schemas/${recordType}/fields/reorder`,
      { method: "POST", body: JSON.stringify({ order }) }
    ).then((res) => res.fields),

  // --- datasets ------------------------------------------------------------

  listDatasets: () =>
    request<{ datasets: DatasetListItem[] }>("/v1/datasets").then((res) => res.datasets),

  getDataset: (datasetRef: string) =>
    request<{ dataset: DatasetDetail }>(`/v1/datasets/${datasetRef}`).then((res) => res.dataset),

  createDataset: (input: CreateDatasetInput) =>
    request<{ dataset: Dataset }>("/v1/datasets", {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.dataset),

  updateDataset: (datasetRef: string, input: UpdateDatasetInput) =>
    request<{ dataset: Dataset }>(`/v1/datasets/${datasetRef}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }).then((res) => res.dataset),

  deleteDataset: (datasetRef: string) =>
    request<{ ok: true }>(`/v1/datasets/${datasetRef}`, {
      method: "DELETE"
    }),

  // dataset field schema (same engine as record types)
  createDatasetField: (datasetRef: string, input: CreateFieldInput) =>
    request<{ field: FieldDefinition }>(
      `/v1/datasets/${datasetRef}/fields`,
      { method: "POST", body: JSON.stringify(input) }
    ).then((res) => res.field),

  updateDatasetField: (datasetRef: string, fieldId: string, input: UpdateFieldInput) =>
    request<{ field: FieldDefinition }>(
      `/v1/datasets/${datasetRef}/fields/${fieldId}`,
      { method: "PATCH", body: JSON.stringify(input) }
    ).then((res) => res.field),

  deleteDatasetField: (datasetRef: string, fieldId: string) =>
    request<{ ok: true }>(`/v1/datasets/${datasetRef}/fields/${fieldId}`, { method: "DELETE" }),

  reorderDatasetFields: (datasetRef: string, order: string[]) =>
    request<{ fields: FieldDefinition[] }>(
      `/v1/datasets/${datasetRef}/fields/reorder`,
      { method: "POST", body: JSON.stringify({ order }) }
    ).then((res) => res.fields),

  // dataset entries
  createDatasetEntry: (datasetRef: string, values: Record<string, unknown>) =>
    request<{ entry: DatasetEntry }>(
      `/v1/datasets/${datasetRef}/entries`,
      { method: "POST", body: JSON.stringify({ values }) }
    ).then((res) => res.entry),

  updateDatasetEntry: (datasetRef: string, entryId: string, values: Record<string, unknown>) =>
    request<{ entry: DatasetEntry }>(
      `/v1/datasets/${datasetRef}/entries/${entryId}`,
      { method: "PATCH", body: JSON.stringify({ values }) }
    ).then((res) => res.entry),

  deleteDatasetEntry: (datasetRef: string, entryId: string) =>
    request<{ ok: true }>(`/v1/datasets/${datasetRef}/entries/${entryId}`, { method: "DELETE" }),

  // --- starter templates ---------------------------------------------------

  listTemplates: () =>
    request<{ templates: Template[] }>("/v1/templates").then((res) => res.templates),

  applyTemplate: (templateKey: string) =>
    request<{ result: ApplyTemplateResult }>(
      `/v1/templates/${templateKey}/apply`,
      { method: "POST", body: JSON.stringify({}) }
    ).then((res) => res.result),

  // --- characters ----------------------------------------------------------

  listCharacters: (params: { membershipId?: string; search?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.membershipId) query.set("membershipId", params.membershipId);
    if (params.search) query.set("search", params.search);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<CharacterListResponse>(`/v1/characters${suffix}`);
  },

  getCharacter: (characterId: string) =>
    request<CharacterResponse>(`/v1/characters/${characterId}`),

  createCharacter: (input: CreateCharacterInput) =>
    request<{ character: Character }>("/v1/characters", {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.character),

  updateCharacter: (characterId: string, input: UpdateCharacterInput) =>
    request<{ character: Character }>(`/v1/characters/${characterId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }).then((res) => res.character),

  deleteCharacter: (characterId: string) =>
    request<{ ok: true }>(`/v1/characters/${characterId}`, {
      method: "DELETE"
    }),

  // --- vehicles ------------------------------------------------------------

  listVehicles: (params: { characterId?: string; membershipId?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.characterId) query.set("characterId", params.characterId);
    if (params.membershipId) query.set("membershipId", params.membershipId);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<VehicleListResponse>(`/v1/vehicles${suffix}`);
  },

  getVehicle: (vehicleId: string) =>
    request<VehicleResponse>(`/v1/vehicles/${vehicleId}`),

  createVehicle: (input: CreateVehicleInput) =>
    request<{ vehicle: Vehicle }>("/v1/vehicles", {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.vehicle),

  updateVehicle: (vehicleId: string, input: UpdateVehicleInput) =>
    request<{ vehicle: Vehicle }>(`/v1/vehicles/${vehicleId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }).then((res) => res.vehicle),

  deleteVehicle: (vehicleId: string) =>
    request<{ ok: true }>(`/v1/vehicles/${vehicleId}`, {
      method: "DELETE"
    }),

  // --- license types -------------------------------------------------------

  listLicenseTypes: () =>
    request<{ licenseTypes: LicenseType[] }>("/v1/license-types").then((res) => res.licenseTypes),

  getLicenseType: (typeRef: string) =>
    request<{ licenseType: LicenseTypeDetail }>(
      `/v1/license-types/${typeRef}`
    ).then((res) => res.licenseType),

  createLicenseType: (input: CreateLicenseTypeInput) =>
    request<{ licenseType: LicenseType }>("/v1/license-types", {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.licenseType),

  updateLicenseType: (typeRef: string, input: UpdateLicenseTypeInput) =>
    request<{ licenseType: LicenseType }>(`/v1/license-types/${typeRef}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }).then((res) => res.licenseType),

  deleteLicenseType: (typeRef: string) =>
    request<{ ok: true }>(`/v1/license-types/${typeRef}`, {
      method: "DELETE"
    }),

  // license type field schema (same engine as record types)
  createLicenseTypeField: (typeRef: string, input: CreateFieldInput) =>
    request<{ field: FieldDefinition }>(
      `/v1/license-types/${typeRef}/fields`,
      { method: "POST", body: JSON.stringify(input) }
    ).then((res) => res.field),

  updateLicenseTypeField: (typeRef: string, fieldId: string, input: UpdateFieldInput) =>
    request<{ field: FieldDefinition }>(
      `/v1/license-types/${typeRef}/fields/${fieldId}`,
      { method: "PATCH", body: JSON.stringify(input) }
    ).then((res) => res.field),

  deleteLicenseTypeField: (typeRef: string, fieldId: string) =>
    request<{ ok: true }>(`/v1/license-types/${typeRef}/fields/${fieldId}`, { method: "DELETE" }),

  reorderLicenseTypeFields: (typeRef: string, order: string[]) =>
    request<{ fields: FieldDefinition[] }>(
      `/v1/license-types/${typeRef}/fields/reorder`,
      { method: "POST", body: JSON.stringify({ order }) }
    ).then((res) => res.fields),

  // --- licenses ------------------------------------------------------------

  listLicenses: (
    params: { characterId?: string; licenseTypeId?: string; status?: LicenseStatus } = {}
  ) => {
    const query = new URLSearchParams();
    if (params.characterId) query.set("characterId", params.characterId);
    if (params.licenseTypeId) query.set("licenseTypeId", params.licenseTypeId);
    if (params.status) query.set("status", params.status);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<{ licenses: License[] }>(`/v1/licenses${suffix}`).then((res) => res.licenses);
  },

  getLicense: (licenseId: string) =>
    request<LicenseResponse>(`/v1/licenses/${licenseId}`),

  issueLicense: (input: IssueLicenseInput) =>
    request<{ license: License }>("/v1/licenses", {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.license),

  updateLicense: (licenseId: string, input: UpdateLicenseInput) =>
    request<{ license: License }>(`/v1/licenses/${licenseId}`, {
      method: "PATCH",
      body: JSON.stringify(input)
    }).then((res) => res.license),

  revokeLicense: (licenseId: string, reason?: string) =>
    request<{ license: License }>(`/v1/licenses/${licenseId}/revoke`, {
      method: "POST",
      body: JSON.stringify(reason ? { reason } : {})
    }).then((res) => res.license),

  // --- records (citations, warrants, arrests) ------------------------------

  listRecords: (
    recordType: CivilianRecordType,
    params: { characterId?: string; status?: string } = {}
  ) => {
    const query = new URLSearchParams();
    if (params.characterId) query.set("characterId", params.characterId);
    if (params.status) query.set("status", params.status);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<RecordListResponse>(`/v1/records/${recordType}${suffix}`);
  },

  getRecord: (recordType: CivilianRecordType, recordId: string) =>
    request<RecordResponse>(`/v1/records/${recordType}/${recordId}`),

  createRecord: (recordType: CivilianRecordType, input: CreateRecordInput) =>
    request<{ record: CivilianRecord }>(`/v1/records/${recordType}`, {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.record),

  updateRecord: (recordType: CivilianRecordType, recordId: string, input: UpdateRecordInput) =>
    request<{ record: CivilianRecord }>(
      `/v1/records/${recordType}/${recordId}`,
      { method: "PATCH", body: JSON.stringify(input) }
    ).then((res) => res.record),

  // --- application forms (staff) -------------------------------------------

  listApplicationForms: () =>
    request<{ forms: ApplicationFormListItem[] }>("/v1/applications").then((res) => res.forms),

  getApplicationForm: (formRef: string) =>
    request<{ form: ApplicationFormDetail }>(`/v1/applications/${formRef}`).then((res) => res.form),

  createApplicationForm: (input: CreateApplicationFormInput) =>
    request<{ form: ApplicationFormDetail }>("/v1/applications", {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.form),

  updateApplicationForm: (formRef: string, input: UpdateApplicationFormInput) =>
    request<{ form: ApplicationFormDetail }>(
      `/v1/applications/${formRef}`,
      { method: "PATCH", body: JSON.stringify(input) }
    ).then((res) => res.form),

  deleteApplicationForm: (formRef: string) =>
    request<{ ok: true }>(`/v1/applications/${formRef}`, {
      method: "DELETE"
    }),

  // application question schema (same engine as record types)
  createApplicationField: (formRef: string, input: CreateFieldInput) =>
    request<{ field: FieldDefinition }>(
      `/v1/applications/${formRef}/fields`,
      { method: "POST", body: JSON.stringify(input) }
    ).then((res) => res.field),

  updateApplicationField: (formRef: string, fieldId: string, input: UpdateFieldInput) =>
    request<{ field: FieldDefinition }>(
      `/v1/applications/${formRef}/fields/${fieldId}`,
      { method: "PATCH", body: JSON.stringify(input) }
    ).then((res) => res.field),

  deleteApplicationField: (formRef: string, fieldId: string) =>
    request<{ ok: true }>(`/v1/applications/${formRef}/fields/${fieldId}`, { method: "DELETE" }),

  reorderApplicationFields: (formRef: string, order: string[]) =>
    request<{ fields: FieldDefinition[] }>(
      `/v1/applications/${formRef}/fields/reorder`,
      { method: "POST", body: JSON.stringify({ order }) }
    ).then((res) => res.fields),

  // --- application responses (staff review) --------------------------------

  listApplicationResponses: (
    params: { formId?: string; status?: ApplicationResponseStatus; applicantId?: string } = {}
  ) => {
    const query = new URLSearchParams();
    if (params.applicantId) query.set("applicantId", params.applicantId);
    if (params.formId) query.set("formId", params.formId);
    if (params.status) query.set("status", params.status);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<{ responses: ApplicationResponseListItem[] }>(
      `/v1/application-responses${suffix}`
    ).then((res) => res.responses);
  },

  getApplicationResponse: (responseId: string) =>
    request<ApplicationResponseDetail>(`/v1/application-responses/${responseId}`),

  addApplicationNote: (responseId: string, body: string) =>
    request<{ event: ApplicationResponseEvent }>(
      `/v1/application-responses/${responseId}/notes`,
      { method: "POST", body: JSON.stringify({ body }) }
    ).then((res) => res.event),

  setApplicationStatus: (responseId: string, input: ApplicationStatusInput) =>
    request<{ response: ApplicationResponseRow }>(
      `/v1/application-responses/${responseId}/status`,
      { method: "POST", body: JSON.stringify(input) }
    ).then((res) => res.response),

  acceptApplication: (responseId: string, input: AcceptApplicationInput = {}) =>
    request<{ response: ApplicationResponseRow; membershipId: string }>(
      `/v1/application-responses/${responseId}/accept`,
      { method: "POST", body: JSON.stringify(input) }
    ),

  denyApplication: (responseId: string, input: DenyApplicationInput) =>
    request<{ response: ApplicationResponseRow }>(
      `/v1/application-responses/${responseId}/deny`,
      { method: "POST", body: JSON.stringify(input) }
    ).then((res) => res.response),

  // --- applications (applicant surface) ------------------------------------

  getApplyForms: () =>
    request<ApplyFormsResponse>("/v1/apply"),

  getApplyForm: (formRef: string) =>
    request<{ form: ApplyFormDetail }>(`/v1/apply/${formRef}`).then((res) => res.form),

  submitApplication: (formRef: string, values: Record<string, unknown>) =>
    request<{ response: { id: string } }>(`/v1/apply/${formRef}`, {
      method: "POST",
      body: JSON.stringify({ values })
    }).then((res) => res.response),

  getMyApplications: () =>
    request<{ responses: MyApplication[] }>("/v1/my-applications").then((res) => res.responses),

  withdrawApplication: (responseId: string) =>
    request<{ response: MyApplication }>(
      `/v1/my-applications/${responseId}/withdraw`,
      { method: "POST", body: JSON.stringify({}) }
    ).then((res) => res.response),

  // --- documents & policies ------------------------------------------------

  listDocuments: () =>
    request<{ documents: DocumentListItem[]; canManage: boolean }>(
      "/v1/documents"
    ).then((res) => res.documents),

  getDocument: (documentRef: string) =>
    request<{ document: DocumentDetail }>(
      `/v1/documents/${documentRef}`
    ).then((res) => res.document),

  createDocument: (input: CreateDocumentInput) =>
    request<{ document: DocumentDetail }>("/v1/documents", {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.document),

  updateDocument: (documentRef: string, input: UpdateDocumentInput) =>
    request<{ document: DocumentDetail }>(
      `/v1/documents/${documentRef}`,
      { method: "PATCH", body: JSON.stringify(input) }
    ).then((res) => res.document),

  deleteDocument: (documentRef: string) =>
    request<{ ok: true }>(`/v1/documents/${documentRef}`, {
      method: "DELETE"
    }),

  listDocumentVersions: (documentRef: string) =>
    request<{ versions: DocumentVersion[] }>(
      `/v1/documents/${documentRef}/versions`
    ).then((res) => res.versions),

  getDocumentVersion: (documentRef: string, version: number) =>
    request<{ version: DocumentVersion }>(
      `/v1/documents/${documentRef}/versions/${version}`
    ).then((res) => res.version),

  restoreDocumentVersion: (documentRef: string, version: number) =>
    request<{ document: DocumentDetail }>(
      `/v1/documents/${documentRef}/versions/${version}/restore`,
      { method: "POST", body: JSON.stringify({}) }
    ).then((res) => res.document),

  getDocumentAudienceOptions: () =>
    request<DocumentAudienceOptions>("/v1/documents/audience-options"),

  // --- announcements -------------------------------------------------------

  listAnnouncements: () =>
    request<{ announcements: AnnouncementListItem[]; canManage: boolean }>(
      "/v1/announcements"
    ).then((res) => res.announcements),

  getAnnouncement: (announcementRef: string) =>
    request<{ announcement: AnnouncementDetail }>(
      `/v1/announcements/${announcementRef}`
    ).then((res) => res.announcement),

  createAnnouncement: (input: CreateAnnouncementInput) =>
    request<{ announcement: AnnouncementDetail }>("/v1/announcements", {
      method: "POST",
      body: JSON.stringify(input)
    }).then((res) => res.announcement),

  updateAnnouncement: (announcementRef: string, input: UpdateAnnouncementInput) =>
    request<{ announcement: AnnouncementDetail }>(
      `/v1/announcements/${announcementRef}`,
      { method: "PATCH", body: JSON.stringify(input) }
    ).then((res) => res.announcement),

  deleteAnnouncement: (announcementRef: string) =>
    request<{ ok: true }>(`/v1/announcements/${announcementRef}`, {
      method: "DELETE"
    }),

  getAnnouncementAudienceOptions: () =>
    request<AnnouncementAudienceOptions>("/v1/announcements/audience-options"),

  // --- audit log -----------------------------------------------------------

  listAuditLogs: (params: AuditLogQuery = {}) => {
    const query = new URLSearchParams();
    if (params.actorId) query.set("actorId", params.actorId);
    if (params.area) query.set("area", params.area);
    if (params.action) query.set("action", params.action);
    if (params.q) query.set("q", params.q);
    if (params.qActions?.length) query.set("qActions", params.qActions.join(","));
    if (params.objectId) query.set("objectId", params.objectId);
    if (params.from) query.set("from", params.from);
    if (params.to) query.set("to", params.to);
    if (params.limit !== undefined) query.set("limit", String(params.limit));
    if (params.offset !== undefined) query.set("offset", String(params.offset));
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<AuditLogPage>(`/v1/audit-logs${suffix}`);
  },

  getAuditLogFilters: () =>
    request<AuditLogFilterOptions>("/v1/audit-logs/filters"),

  // --- Discord integration -------------------------------------------------

  getDiscord: () =>
    request<DiscordConnectionResponse>("/v1/discord"),

  getDiscordInstallUrl: () =>
    request<{ url: string }>("/v1/discord/install-url").then((res) => res.url),

  disconnectDiscordConnection: (connectionId: string) =>
    request<{ ok: true }>(
      `/v1/discord/connections/${connectionId}/disconnect`,
      { method: "POST", body: JSON.stringify({}) }
    ),

  updateDiscordConnectionSettings: (
    connectionId: string,
    settings: DiscordConnectionSettingsPatch
  ) =>
    request<{ settings: DiscordConnection["settings"] }>(
      `/v1/discord/connections/${connectionId}/settings`,
      { method: "PATCH", body: JSON.stringify(settings) }
    ),

  getDiscordConnectionRoles: (connectionId: string) =>
    request<{ roles: DiscordRoleOption[] }>(
      `/v1/discord/connections/${connectionId}/roles`
    ).then((res) => res.roles),

  getDiscordConnectionChannels: (connectionId: string) =>
    request<{ channels: DiscordChannelOption[] }>(
      `/v1/discord/connections/${connectionId}/channels`
    ).then((res) => res.channels),

  previewDiscordSync: () =>
    request<{ servers: DiscordSyncPreviewServer[] }>("/v1/discord/resync/preview", {
      method: "POST",
      body: JSON.stringify({})
    }).then((res) => res.servers),

  /** Sync everyone, putting the mappings from the preview into effect. */
  resyncDiscord: (mappingIds: string[]) =>
    request<{ ok: true }>("/v1/discord/resync", {
      method: "POST",
      body: JSON.stringify({ mappingIds })
    }),

  listDiscordEvents: () =>
    request<{ events: DiscordSyncEvent[] }>("/v1/discord/events").then((res) => res.events),

  listDiscordMappings: () =>
    request<{ mappings: DiscordRoleMapping[] }>("/v1/discord/mappings").then((res) => res.mappings),

  createDiscordMappings: (input: CreateDiscordMappingsInput) =>
    request<{ count: number }>("/v1/discord/mappings", {
      method: "POST",
      body: JSON.stringify(input)
    }),

  deleteDiscordMapping: (mappingId: string) =>
    request<{ ok: true }>(`/v1/discord/mappings/${mappingId}`, {
      method: "DELETE"
    }),

  getDiscordMemberStates: (membershipId: string) =>
    request<{ states: DiscordMemberState[] }>(
      `/v1/discord/members/${membershipId}`
    ).then((res) => res.states),

  resyncDiscordMember: (membershipId: string) =>
    request<{ ok: true }>(
      `/v1/discord/members/${membershipId}/resync`,
      { method: "POST", body: JSON.stringify({}) }
    ),

  /** Unlink the current user's Discord account (auth service). */
  unlinkDiscord: () =>
    fetch(`${env.authUrl}/link/discord/disconnect`, {
      method: "POST",
      credentials: "include"
    }).then((res) => {
      if (!res.ok) {
        throw new Error("Failed to unlink Discord");
      }
    }),

  // --- CAD module settings -------------------------------------------------
  getCadSettings: () =>
    request<CadSettingsResponse>("/v1/cad/settings"),

  listMapPlayers: () =>
    request<{ game: "connected" | "none" | "unreachable"; players: MapPlayer[] }>("/v1/cad/settings/players"),

  updateCadSettings: (update: CadSettingsUpdate) =>
    request<{ settings: CadModuleSettings }>("/v1/cad/settings", {
      method: "PATCH",
      body: JSON.stringify(update)
    }).then((res) => res.settings),

  // --- Game integration (ER:LC server key) -----------------------------------

  getStatus: () =>
    request<{ checks: StatusCheck[] }>("/v1/status").then((res) => res.checks),

  listGameConnections: () =>
    request<{ connections: GameConnection[] }>("/v1/integrations").then((res) => res.connections),

  /** Verify a raw ER:LC server key and store it (encrypted service-side). */
  connectGameServer: (serverKey: string) =>
    request<{ connection: GameConnection; server: GameServerSummary }>(
      "/v1/integrations",
      { method: "POST", body: JSON.stringify({ provider: "erlc", serverKey }) }
    ),

  rotateGameServerKey: (connectionId: string, serverKey: string) =>
    request<{ connection: GameConnection; server: GameServerSummary }>(
      `/v1/integrations/${connectionId}/key`,
      { method: "PUT", body: JSON.stringify({ serverKey }) }
    ),

  testGameConnection: (connectionId: string) =>
    request<GameConnectionTest>(`/v1/integrations/${connectionId}/test`, {
      method: "POST"
    }),

  disconnectGameServer: (connectionId: string) =>
    request<{ ok: true }>(`/v1/integrations/${connectionId}/disconnect`, {
      method: "POST"
    })
};

/** A short, non-secret summary of the connected ER:LC server. */
export interface GameServerSummary {
  name: string | null;
  currentPlayers: number;
  maxPlayers: number;
  internalServerId: string | null;
  authorizationUrl: string | null;
}

/** Client-safe view of a community's game connection — never the key itself. */
export interface GameConnection {
  id: string;
  provider: string;
  status: "connected" | "error" | "disconnected";
  /** Whether a server key is stored right now. */
  configured: boolean;
  /** Last characters of the stored key, for recognition. */
  keyHint: string | null;
  settings: Record<string, unknown>;
  /** PRC owner authorization URL for remote server management commands, when configured. */
  authorizationUrl: string | null;
  lastError: string | null;
  lastSyncedAt: string | null;
  /** When the game last sent something to the webhook address. */
  lastEventAt: string | null;
  /** When one of those was a member's chat command that could be read. */
  lastCommandAt: string | null;
  connectedByAccountId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type GameConnectionTest =
  | { ok: true; server: GameServerSummary }
  | { ok: false; error: string };

/** Build the auth-service URL that starts the Discord account-link flow. */
export function discordLinkUrl(returnTo: string): string {
  return `${env.authUrl}/link/discord?returnTo=${encodeURIComponent(returnTo)}`;
}
