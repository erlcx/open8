export const cmsPermissionKeys = [
  "cms.community.read",
  "cms.community.update",
  "cms.members.read",
  "cms.members.manage",
  "cms.departments.read",
  "cms.departments.manage",
  "cms.ranks.manage",
  "cms.roles.manage",
  "cms.audit.read",
  "cms.discord.manage",
  "cms.integrations.manage",
  "cms.records.schema.read",
  "cms.records.schema.manage",
  "cms.records.datasets.read",
  "cms.records.datasets.manage",
  "cms.records.read",
  "cms.records.manage",
  "cms.applications.read",
  "cms.applications.manage",
  "cms.applications.review",
  "cms.applications.edit",
  "cms.documents.read",
  "cms.documents.manage",
  "cms.announcements.read",
  "cms.announcements.manage",
  "cms.media.manage"
] as const;

export const cadPermissionKeys = [
  "cad.access",
  "cad.dispatch",
  "cad.command",
  "cad.units.manage",
  "cad.calls.self",
  "cad.calls.manage",
  "cad.fire_ems.manage",
  "cad.civilians.manage",
  "cad.vehicles.manage",
  "cad.bolos.manage",
  "cad.warrants.manage",
  "cad.citations.manage",
  "cad.arrests.manage",
  "cad.records.read",
  "cad.settings.manage"
] as const;

export const radioPermissionKeys = [
  "radio.access",
  "radio.channels.manage",
  "radio.members.moderate"
] as const;

export type CmsPermissionKey = (typeof cmsPermissionKeys)[number];
export type CadPermissionKey = (typeof cadPermissionKeys)[number];
export type RadioPermissionKey = (typeof radioPermissionKeys)[number];
export type PermissionKey = CmsPermissionKey | CadPermissionKey | RadioPermissionKey;

export type PermissionGroup =
  | "Department"
  | "Members"
  | "Applications"
  | "Dispatch"
  | "Records"
  | "Content"
  | "Radio"
  | "Community";

/**
 * Which kind of rank may grant a permission:
 * - `department` — a department rank (scoped to its department) or a community
 *   rank (community-wide).
 * - `community` — a community rank only, community-wide.
 */
export type PermissionTier = "department" | "community";

export interface PermissionDefinition {
  key: PermissionKey;
  label: string;
  description: string;
  group: PermissionGroup;
  tier: PermissionTier;
}

/**
 * Catalog of every permission, grouped for the rank editor. Order here is the
 * order shown in the UI. CAD permissions are honored by the CAD app once built.
 */
export const permissionDefinitions: readonly PermissionDefinition[] = [
  // --- Department-tier: a department rank grants these for its department; a
  //     community rank grants them community-wide. ---
  { key: "cms.departments.read", label: "View department", description: "See this department and its roster.", group: "Department", tier: "department" },
  { key: "cms.departments.manage", label: "Manage department", description: "Edit the department's settings.", group: "Department", tier: "department" },
  { key: "cms.ranks.manage", label: "Manage ranks", description: "Create, edit, and reorder ranks.", group: "Department", tier: "department" },

  { key: "cms.members.read", label: "View members", description: "See who's in the department.", group: "Members", tier: "department" },
  { key: "cms.members.manage", label: "Manage members", description: "Add, remove, rank, and assign callsigns.", group: "Members", tier: "department" },

  // Applications: review/edit act on one department's forms; read/manage are community-wide.
  { key: "cms.applications.review", label: "Review applications", description: "Read and decide on applications to this department.", group: "Applications", tier: "department" },
  { key: "cms.applications.edit", label: "Edit application forms", description: "Build and edit this department's application forms.", group: "Applications", tier: "department" },

  { key: "cad.access", label: "Access the CAD", description: "Open the CAD/MDT.", group: "Dispatch", tier: "department" },
  { key: "cad.dispatch", label: "Operate the dispatch board", description: "Work the board for everyone: create calls, assign and clear any unit, and set a call's status, including closing and cancelling it.", group: "Dispatch", tier: "department" },
  { key: "cad.command", label: "Run in-game commands", description: "Execute commands on the live game server from the CAD.", group: "Dispatch", tier: "department" },
  { key: "cad.units.manage", label: "Manage units", description: "Go on duty and manage unit status.", group: "Dispatch", tier: "department" },
  { key: "cad.calls.self", label: "Self-dispatch", description: "As a unit, start your own on-view calls and add notes to calls you're attached to — without dispatcher authority over other units.", group: "Dispatch", tier: "department" },
  { key: "cad.calls.manage", label: "Manage calls", description: "Full call administration: create, edit, close, and cancel calls (includes working the board).", group: "Dispatch", tier: "department" },
  { key: "cad.fire_ems.manage", label: "Fire / EMS", description: "Work Fire/EMS units and calls and file incident reports.", group: "Dispatch", tier: "department" },

  { key: "cad.records.read", label: "View records", description: "Search and read CAD records.", group: "Records", tier: "department" },
  { key: "cad.civilians.manage", label: "Civilian profiles", description: "Manage civilian profiles.", group: "Records", tier: "department" },
  { key: "cad.vehicles.manage", label: "Vehicle registry", description: "Manage registered vehicles.", group: "Records", tier: "department" },
  { key: "cad.bolos.manage", label: "BOLOs", description: "Create and manage BOLOs.", group: "Records", tier: "department" },
  { key: "cad.warrants.manage", label: "Warrants", description: "Issue, serve, and void warrants.", group: "Records", tier: "department" },
  { key: "cad.citations.manage", label: "Citations", description: "Issue and manage citations.", group: "Records", tier: "department" },
  { key: "cad.arrests.manage", label: "Arrest records", description: "Create and manage arrest records.", group: "Records", tier: "department" },

  { key: "radio.access", label: "Use Radio", description: "Open Radio; join and speak per each channel's access rules.", group: "Radio", tier: "department" },

  // --- Community-tier: granted only by a community rank, community-wide. ---
  { key: "cms.community.read", label: "View community", description: "See community details.", group: "Community", tier: "community" },
  { key: "cms.community.update", label: "Edit community", description: "Edit community settings and branding.", group: "Community", tier: "community" },
  { key: "cms.applications.read", label: "View all applications", description: "See every application form and response in the community.", group: "Applications", tier: "community" },
  { key: "cms.applications.manage", label: "Manage all applications", description: "Build any form and review, accept, or deny any application.", group: "Applications", tier: "community" },
  { key: "cms.records.schema.read", label: "View record schemas", description: "View custom record-type field schemas.", group: "Community", tier: "community" },
  { key: "cms.records.schema.manage", label: "Configure record schemas", description: "Define and edit custom record-type fields.", group: "Community", tier: "community" },
  { key: "cms.records.datasets.read", label: "View datasets", description: "Browse reference datasets like the penal code.", group: "Community", tier: "community" },
  { key: "cms.records.datasets.manage", label: "Manage datasets", description: "Create datasets and edit their fields and entries.", group: "Community", tier: "community" },
  { key: "cms.records.read", label: "View civilian records", description: "Read any member's characters, vehicles, licenses, and records.", group: "Community", tier: "community" },
  { key: "cms.records.manage", label: "Manage civilian records", description: "Create and edit characters, vehicles, licenses, and records on a member's behalf.", group: "Community", tier: "community" },
  { key: "cms.documents.read", label: "View all documents", description: "Read every document, including drafts and staff-only policies.", group: "Content", tier: "community" },
  { key: "cms.documents.manage", label: "Manage documents", description: "Create, edit, publish, and delete documents and policies.", group: "Content", tier: "community" },
  { key: "cms.announcements.read", label: "View all announcements", description: "Read every announcement, including drafts and staff-only posts.", group: "Content", tier: "community" },
  { key: "cms.announcements.manage", label: "Manage announcements", description: "Write, publish, pin, and delete announcements.", group: "Content", tier: "community" },
  { key: "cms.roles.manage", label: "Manage roles", description: "Create and assign community roles.", group: "Community", tier: "community" },
  { key: "cms.discord.manage", label: "Manage Discord", description: "Connect the Discord server, map ranks and departments to roles, and resync.", group: "Community", tier: "community" },
  { key: "cms.integrations.manage", label: "Manage game integration", description: "Connect the game server, manage its server key, and configure live CAD sync.", group: "Community", tier: "community" },
  { key: "cms.audit.read", label: "View audit log", description: "Read the community audit log.", group: "Community", tier: "community" },
  { key: "cms.media.manage", label: "Manage media library", description: "Browse, label, and archive every image uploaded to the community, including character and record photos.", group: "Community", tier: "community" },
  { key: "cad.settings.manage", label: "Manage CAD settings", description: "Configure CAD modules.", group: "Community", tier: "community" },

  { key: "radio.channels.manage", label: "Manage Radio channels", description: "Create, edit, delete, move, and lock radio channels and categories, and set their access rules.", group: "Radio", tier: "community" },
  { key: "radio.members.moderate", label: "Moderate Radio", description: "Move, mute, and disconnect members in radio channels.", group: "Radio", tier: "community" }
];

const permissionTierByKey = new Map<string, PermissionTier>(
  permissionDefinitions.map((definition) => [definition.key, definition.tier])
);

export function permissionTier(key: string): PermissionTier | undefined {
  return permissionTierByKey.get(key);
}

/**
 * Permission keys a rank of the given scope may grant. Department ranks grant
 * department-tier permissions only; community ranks grant department-tier
 * (applied community-wide) plus community-tier permissions.
 */
export function rankPermissionKeys(scope: "department" | "community"): PermissionKey[] {
  return permissionDefinitions
    .filter((definition) => scope === "community" || definition.tier === "department")
    .map((definition) => definition.key);
}

/** Whether a rank of the given scope is allowed to grant a permission key. */
export function canRankGrant(key: string, scope: "department" | "community"): key is PermissionKey {
  const tier = permissionTier(key);
  if (!tier) {
    return false;
  }
  return scope === "community" || tier === "department";
}

export type MemberStatus = "active" | "suspended" | "removed" | "banned";
/** A permission is held community-wide (via a community rank) or for one department. */
export type PermissionScope = "community" | "department";

export interface PermissionAssignment {
  key: PermissionKey;
  scope: PermissionScope;
  departmentId?: string | null;
}

export interface PermissionSubject {
  accountId: string;
  communityOwnerAccountId: string;
  membershipStatus: MemberStatus;
  leadDepartmentIds?: readonly string[];
  permissions?: readonly PermissionAssignment[];
  /**
   * Set while an owner/admin is previewing the community "as a rank". It
   * suppresses the implicit owner-is-above-everything short-circuit so the
   * subject is resolved purely from `permissions`, making the preview faithful.
   */
  previewAsNonOwner?: boolean;
}

export interface PermissionCheck {
  key: PermissionKey;
  departmentId?: string | null;
}

const blockedStatuses = new Set<MemberStatus>(["suspended", "removed", "banned"]);

export function isCommunityOwner(subject: PermissionSubject) {
  if (subject.previewAsNonOwner) {
    return false;
  }
  return subject.accountId === subject.communityOwnerAccountId;
}

export function canAccessCommunity(subject: PermissionSubject) {
  return isCommunityOwner(subject) || !blockedStatuses.has(subject.membershipStatus);
}

export function hasCommunityPermission(subject: PermissionSubject, key: PermissionKey) {
  return hasPermission(subject, { key });
}

export function hasDepartmentPermission(
  subject: PermissionSubject,
  key: PermissionKey,
  departmentId: string
) {
  return hasPermission(subject, { key, departmentId });
}

/**
 * Whether the subject holds a permission in any scope (community-wide or a
 * specific department). Useful for "can the user reach this area at all" gates
 * where a department-scoped grant should count, without pinning a department.
 */
export function holdsPermissionInAnyScope(subject: PermissionSubject, key: PermissionKey) {
  if (isCommunityOwner(subject)) {
    return true;
  }
  if (!canAccessCommunity(subject)) {
    return false;
  }
  return Boolean(subject.permissions?.some((permission) => permission.key === key));
}

export function hasCadPermission(
  subject: PermissionSubject,
  key: CadPermissionKey,
  departmentId?: string | null
) {
  return hasPermission(subject, { key, departmentId });
}

/**
 * A member's CAD capabilities: one flag per {@link cadPermissionKeys} entry,
 * answering "does this member hold the permission anywhere" (community-wide or via
 * any department rank). The owner implicitly holds all; suspended/removed/banned
 * members hold none — both inherited from {@link holdsPermissionInAnyScope}. This
 * is the permission-derived layer the CAD access resolver builds on; per-department
 * checks still use {@link hasCadPermission} at the operational routes.
 */
export interface CadCapabilities {
  /** Open the CAD/MDT at all. */
  canAccess: boolean;
  canDispatch: boolean;
  /** Run in-game commands on the live game server (privileged). */
  canRunCommands: boolean;
  canManageUnits: boolean;
  /** Start your own on-view calls and annotate calls you're attached to. */
  canSelfDispatch: boolean;
  canManageCalls: boolean;
  /** Work Fire/EMS units and calls and file incident reports. */
  canManageFireEms: boolean;
  canManageCivilians: boolean;
  canManageVehicles: boolean;
  canManageBolos: boolean;
  canManageWarrants: boolean;
  canManageCitations: boolean;
  canManageArrests: boolean;
  canReadRecords: boolean;
  canManageSettings: boolean;
}

export function cadCapabilities(subject: PermissionSubject): CadCapabilities {
  return {
    canAccess: holdsPermissionInAnyScope(subject, "cad.access"),
    canDispatch: holdsPermissionInAnyScope(subject, "cad.dispatch"),
    canRunCommands: holdsPermissionInAnyScope(subject, "cad.command"),
    canManageUnits: holdsPermissionInAnyScope(subject, "cad.units.manage"),
    canSelfDispatch: holdsPermissionInAnyScope(subject, "cad.calls.self"),
    canManageCalls: holdsPermissionInAnyScope(subject, "cad.calls.manage"),
    canManageFireEms: holdsPermissionInAnyScope(subject, "cad.fire_ems.manage"),
    canManageCivilians: holdsPermissionInAnyScope(subject, "cad.civilians.manage"),
    canManageVehicles: holdsPermissionInAnyScope(subject, "cad.vehicles.manage"),
    canManageBolos: holdsPermissionInAnyScope(subject, "cad.bolos.manage"),
    canManageWarrants: holdsPermissionInAnyScope(subject, "cad.warrants.manage"),
    canManageCitations: holdsPermissionInAnyScope(subject, "cad.citations.manage"),
    canManageArrests: holdsPermissionInAnyScope(subject, "cad.arrests.manage"),
    canReadRecords: holdsPermissionInAnyScope(subject, "cad.records.read"),
    canManageSettings: holdsPermissionInAnyScope(subject, "cad.settings.manage")
  };
}

/**
 * Authority over a specific department: granted to the owner, to a community
 * rank holding the permission community-wide, or to a member whose rank in that
 * department grants it. This is the combined check the department/rank routes use.
 */
export function canManageDepartment(
  subject: PermissionSubject,
  key: PermissionKey,
  departmentId: string
) {
  return hasCommunityPermission(subject, key) || hasDepartmentPermission(subject, key, departmentId);
}

export function hasPermission(subject: PermissionSubject, check: PermissionCheck) {
  if (isCommunityOwner(subject)) {
    return true;
  }

  if (!canAccessCommunity(subject)) {
    return false;
  }

  if (
    check.departmentId &&
    subject.leadDepartmentIds?.includes(check.departmentId) &&
    isDepartmentLeaderPermission(check.key)
  ) {
    return true;
  }

  return Boolean(
    subject.permissions?.some((permission) => {
      if (permission.key !== check.key) {
        return false;
      }

      // A department-scoped grant only satisfies a check for that same department;
      // a community-scoped grant (a community rank) satisfies any check.
      if (permission.scope === "department") {
        return Boolean(check.departmentId && permission.departmentId === check.departmentId);
      }

      return true;
    })
  );
}

function isDepartmentLeaderPermission(key: PermissionKey) {
  return (
    key === "cms.departments.read" ||
    key === "cms.members.read" ||
    key === "cad.access" ||
    key === "cad.units.manage"
  );
}
