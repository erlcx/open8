import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import { cadCapabilities, type CadCapabilities } from "@openten8/permissions";
import type {
  CadFireEmsConfig,
  CadMapConfig,
  CadLists,
  CadModule,
  MemberStatus
} from "@openten8/types";

import type { CommunityAccess } from "./access";
import { loadCadSettings } from "./cad-settings";

/** One of the member's active department memberships (CAD organization/eligibility). */
export interface CadDepartmentMembership {
  id: string;
  name: string;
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
  const [departments, settings] = await Promise.all([
    loadMemberDepartments(access.membership.id),
    loadCadSettings()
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
    departments
  };
}

/** The member's active (non-removed) department assignments, excluding archived departments. */
async function loadMemberDepartments(membershipId: string): Promise<CadDepartmentMembership[]> {
  const rows = await db
    .select({
      id: schema.departments.id,
      name: schema.departments.name,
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
