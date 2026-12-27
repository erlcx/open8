import { and, desc, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { cadCapabilities, type CadCapabilities } from "@open8/permissions";
import type {
  CadFireEmsConfig,
  CadMapConfig,
  CadLists,
  CadModule,
  MemberStatus
} from "@open8/types";

import type { CommunityAccess } from "./access";
import { loadCadModules, loadCadSettings } from "./cad-settings";
import { blocked, forbidden } from "./errors";

/** One of the member's active department memberships (CAD organization/eligibility). */
export interface CadDepartmentMembership {
  id: string;
  name: string;
  shortName: string | null;
  color: string;
  slug: string;
  /** The department's uploaded icon (CDN URL), for visual identification in pickers. */
  iconUrl: string | null;
  /** The member's callsign within this department, if assigned. */
  callsign: string | null;
}

export interface CadAccess extends CadLists {
  /** Whether the member can open the CAD at all (holds `cad.access`; owner always). */
  canAccess: boolean;
  /** The viewer's own membership id (e.g. to find "my" unit on the dispatch board). */
  membershipId: string;
  /** The member's real membership status (a blocked status can't reach this resolver). */
  membershipStatus: MemberStatus;
  /** Per-tool capabilities, derived from the member's ranks/permissions. */
  capabilities: CadCapabilities;
  /** Which CAD modules the community runs (owner-configured); a tool needs both an
   *  enabled module and a matching capability to appear. */
  modules: Record<CadModule, boolean>;
  /** Live-map base image + calibration; null fields ⇒ the map isn't configured yet. */
  map: CadMapConfig;
  /** Fire/EMS options the CAD reads (e.g. whether patient care notes are enabled). */
  fireEms: CadFireEmsConfig;
  /** The member's active departments. */
  departments: CadDepartmentMembership[];
  /** The one they were last on duty for, if they're still in it. */
  lastDepartmentId: string | null;
  /** Members can type `;ts` and `;panic` in the game: one of them has been read before. */
  gameCommands: boolean;
}

/**
 * Derive a member's CAD access from a resolved {@link CommunityAccess}: capabilities
 * from their ranks/permissions (the resolved subject, so "view as role" is honored)
 * and their active departments.
 *
 * Suspended/removed/banned restrictions are already enforced upstream — those
 * memberships fail `getCommunityAccess`'s community gate and never reach here; and
 * `cadCapabilities` itself returns no capabilities for a blocked subject.
 */
export async function resolveCadAccess(access: CommunityAccess): Promise<CadAccess> {
  const capabilities = cadCapabilities(access.subject);
  const [departments, settings, lastUnit, gameConnection] = await Promise.all([
    loadMemberDepartments(access.membership.id),
    loadCadSettings(),
    db.query.cadUnits.findFirst({
      where: eq(schema.cadUnits.membershipId, access.membership.id),
      orderBy: desc(schema.cadUnits.onDutyAt),
      columns: { departmentId: true }
    }),
    db.query.gameConnections.findFirst({
      where: and(
        ne(schema.gameConnections.status, "disconnected"),
        isNotNull(schema.gameConnections.lastCommandAt),
        isNull(schema.gameConnections.archivedAt)
      ),
      columns: { id: true }
    })
  ]);

  return {
    canAccess: capabilities.canAccess,
    membershipId: access.membership.id,
    membershipStatus: access.membership.status,
    capabilities,
    modules: settings.modules,
    map: settings.map,
    fireEms: settings.fireEms,
    unitStatuses: settings.unitStatuses,
    callPriorities: settings.callPriorities,
    incidentTypes: settings.incidentTypes,
    departments,
    lastDepartmentId:
      departments.find((department) => department.id === lastUnit?.departmentId)?.id ?? null,
    gameCommands: Boolean(gameConnection)
  };
}

/** Refuse tools the community has turned off. One enabled module out of `keys` is enough. */
export async function requireCadModule(...keys: CadModule[]) {
  const modules = await loadCadModules();
  if (!keys.some((key) => modules[key])) {
    throw blocked("A community admin has turned this part of the CAD off.");
  }
}

/** The modules that share the board of units and calls. */
export const boardModules: CadModule[] = ["dispatch", "fire_ems"];

/**
 * Anyone who works dispatch (units or calls) may read the board, units and calls
 * alike: holding only `cad.units.manage` is enough to read any open call.
 */
export function canReadBoard(c: CadCapabilities): boolean {
  return c.canDispatch || c.canManageCalls || c.canManageFireEms || c.canManageUnits;
}

export function requireBoardRead(access: CommunityAccess) {
  if (!canReadBoard(cadCapabilities(access.subject))) throw forbidden();
}

/** Whether the board should be sent to this member at all: permitted, and in use. */
export function seesBoard({ capabilities, modules }: CadAccess): boolean {
  return canReadBoard(capabilities) && boardModules.some((key) => modules[key]);
}

/** The member's active (non-removed) department assignments, excluding archived departments. */
async function loadMemberDepartments(membershipId: string): Promise<CadDepartmentMembership[]> {
  const rows = await db
    .select({
      id: schema.departments.id,
      name: schema.departments.name,
      shortName: schema.departments.shortName,
      color: schema.departments.color,
      slug: schema.departments.slug,
      iconUrl: schema.departments.iconUrl,
      callsign: schema.memberDepartmentAssignments.callsign
    })
    .from(schema.memberDepartmentAssignments)
    .innerJoin(
      schema.departments,
      eq(schema.memberDepartmentAssignments.departmentId, schema.departments.id)
    )
    .where(
      and(
        eq(schema.memberDepartmentAssignments.membershipId, membershipId),
        isNull(schema.memberDepartmentAssignments.removedAt),
        isNull(schema.departments.archivedAt)
      )
    );

  return rows;
}
