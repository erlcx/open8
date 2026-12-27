import { describe, expect, it } from "vitest";

import {
  cadCapabilities,
  canManageDepartment,
  canRankGrant,
  hasCadPermission,
  hasCommunityPermission,
  hasDepartmentPermission,
  holdsPermissionInAnyScope,
  permissionTier,
  rankPermissionKeys,
  type PermissionSubject
} from "./index";

const baseSubject: PermissionSubject = {
  accountId: "member-1",
  communityOwnerAccountId: "owner-1",
  membershipStatus: "active",
  permissions: []
};

describe("permission checks", () => {
  it("allows owners to do everything", () => {
    const owner = {
      ...baseSubject,
      accountId: "owner-1",
      membershipStatus: "removed" as const
    };

    expect(hasCommunityPermission(owner, "cms.roles.manage")).toBe(true);
    expect(hasCadPermission(owner, "cad.settings.manage")).toBe(true);
  });

  it("grants community-wide authority through a community-scoped grant", () => {
    // A community rank grants its permissions community-wide.
    const communityRank: PermissionSubject = {
      ...baseSubject,
      permissions: [{ key: "cms.members.manage", scope: "community" }]
    };

    expect(hasCommunityPermission(communityRank, "cms.members.manage")).toBe(true);
    // A community-wide grant also satisfies a per-department check.
    expect(hasDepartmentPermission(communityRank, "cms.members.manage", "leo")).toBe(true);
  });

  it("allows department leaders to use leader-scoped department permissions", () => {
    const leader: PermissionSubject = {
      ...baseSubject,
      leadDepartmentIds: ["leo"]
    };

    expect(hasDepartmentPermission(leader, "cms.members.read", "leo")).toBe(true);
    expect(hasDepartmentPermission(leader, "cms.members.manage", "leo")).toBe(false);
  });

  it("allows regular members only through assigned permissions", () => {
    const member: PermissionSubject = {
      ...baseSubject,
      permissions: [{ key: "cad.access", scope: "community" }]
    };

    expect(hasCadPermission(member, "cad.access")).toBe(true);
    expect(hasCommunityPermission(member, "cms.members.manage")).toBe(false);
  });

  it("blocks suspended members", () => {
    expect(
      hasCommunityPermission(
        {
          ...baseSubject,
          membershipStatus: "suspended",
          permissions: [{ key: "cms.members.manage", scope: "community" }]
        },
        "cms.members.manage"
      )
    ).toBe(false);
  });

  it("grants department authority through a rank's department-scoped permissions", () => {
    // A member whose rank in "leo" grants manage-members.
    const ranked: PermissionSubject = {
      ...baseSubject,
      permissions: [{ key: "cms.members.manage", scope: "department", departmentId: "leo" }]
    };

    expect(canManageDepartment(ranked, "cms.members.manage", "leo")).toBe(true);
    // ...but only for that department, not another.
    expect(canManageDepartment(ranked, "cms.members.manage", "fire")).toBe(false);
    // ...and a department-scoped grant doesn't satisfy a community-wide check.
    expect(hasCommunityPermission(ranked, "cms.members.manage")).toBe(false);
  });

  it("lets a community rank and the owner manage any department", () => {
    const communityManager: PermissionSubject = {
      ...baseSubject,
      permissions: [{ key: "cms.departments.manage", scope: "community" }]
    };
    expect(canManageDepartment(communityManager, "cms.departments.manage", "leo")).toBe(true);
    expect(canManageDepartment(communityManager, "cms.departments.manage", "fire")).toBe(true);

    const owner: PermissionSubject = { ...baseSubject, accountId: "owner-1" };
    expect(canManageDepartment(owner, "cms.ranks.manage", "leo")).toBe(true);
  });

  it("scopes rank-grantable permissions by rank tier", () => {
    const department = rankPermissionKeys("department");
    const community = rankPermissionKeys("community");

    // Department ranks carry department-tier permissions only.
    expect(department).toContain("cms.members.manage");
    expect(department).toContain("cms.applications.review");
    expect(department).toContain("cms.applications.edit");
    expect(department).not.toContain("cms.applications.manage"); // community-tier
    expect(department).not.toContain("cms.records.manage"); // community-tier

    // Documents are community-tier: a community rank grants them, a department rank can't.
    expect(department).not.toContain("cms.documents.manage");
    expect(community).toContain("cms.documents.read");
    expect(community).toContain("cms.documents.manage");

    // Announcements are community-tier too, mirroring documents.
    expect(department).not.toContain("cms.announcements.manage");
    expect(community).toContain("cms.announcements.read");
    expect(community).toContain("cms.announcements.manage");

    // Game integration is community-tier, like Discord: a community rank grants it.
    expect(department).not.toContain("cms.integrations.manage");
    expect(community).toContain("cms.integrations.manage");

    // Running in-game commands is a department-tier dispatch capability.
    expect(department).toContain("cad.command");

    // Community ranks add community-tier permissions.
    expect(community).toContain("cms.members.manage");
    expect(community).toContain("cms.applications.manage");
    expect(community).toContain("cms.roles.manage");
  });

  it("enforces tiers via canRankGrant", () => {
    expect(canRankGrant("cms.members.manage", "department")).toBe(true);
    expect(canRankGrant("cms.applications.manage", "department")).toBe(false);
    expect(canRankGrant("cms.applications.manage", "community")).toBe(true);
    expect(canRankGrant("cms.not.a.permission", "community")).toBe(false);
  });

  it("reports department-scoped grants via holdsPermissionInAnyScope", () => {
    const reviewer: PermissionSubject = {
      ...baseSubject,
      permissions: [{ key: "cms.applications.review", scope: "department", departmentId: "leo" }]
    };
    expect(holdsPermissionInAnyScope(reviewer, "cms.applications.review")).toBe(true);
    expect(holdsPermissionInAnyScope(reviewer, "cms.applications.manage")).toBe(false);
    // The department-scoped grant only applies to its own department.
    expect(hasDepartmentPermission(reviewer, "cms.applications.review", "leo")).toBe(true);
    expect(hasDepartmentPermission(reviewer, "cms.applications.review", "fire")).toBe(false);
  });

  it("treats an owner previewing as a rank like a normal member", () => {
    // While previewing, the owner short-circuit is suppressed: the subject only
    // holds what the previewed rank grants (here, department-scoped manage in leo).
    const previewing: PermissionSubject = {
      ...baseSubject,
      accountId: "owner-1",
      previewAsNonOwner: true,
      permissions: [{ key: "cms.members.manage", scope: "department", departmentId: "leo" }]
    };

    expect(canManageDepartment(previewing, "cms.members.manage", "leo")).toBe(true);
    expect(canManageDepartment(previewing, "cms.members.manage", "fire")).toBe(false);
    // No longer treated as the all-powerful owner.
    expect(hasCommunityPermission(previewing, "cms.roles.manage")).toBe(false);
  });

  it("blocks removed members", () => {
    expect(
      hasCadPermission(
        {
          ...baseSubject,
          membershipStatus: "removed",
          permissions: [{ key: "cad.access", scope: "community" }]
        },
        "cad.access"
      )
    ).toBe(false);
  });
});

describe("radio permissions", () => {
  it("declares the expected tiers", () => {
    expect(permissionTier("radio.access")).toBe("department");
    expect(permissionTier("radio.channels.manage")).toBe("community");
    expect(permissionTier("radio.members.moderate")).toBe("community");
  });

  it("grants the owner every radio capability, even when their membership is blocked", () => {
    const owner: PermissionSubject = {
      ...baseSubject,
      accountId: "owner-1",
      membershipStatus: "removed"
    };

    expect(holdsPermissionInAnyScope(owner, "radio.access")).toBe(true);
    expect(hasCommunityPermission(owner, "radio.channels.manage")).toBe(true);
    expect(hasCommunityPermission(owner, "radio.members.moderate")).toBe(true);
  });

  it("grants an administrator community rank every radio capability", () => {
    // An Administrator community rank expands to every community-grantable key.
    const administrator: PermissionSubject = {
      ...baseSubject,
      permissions: rankPermissionKeys("community").map((key) => ({ key, scope: "community" as const }))
    };

    expect(hasCommunityPermission(administrator, "radio.channels.manage")).toBe(true);
    expect(hasCommunityPermission(administrator, "radio.members.moderate")).toBe(true);
    expect(holdsPermissionInAnyScope(administrator, "radio.access")).toBe(true);
  });

  it("reflects only the radio keys a community rank actually holds", () => {
    const manager: PermissionSubject = {
      ...baseSubject,
      permissions: [{ key: "radio.channels.manage", scope: "community" }]
    };

    expect(hasCommunityPermission(manager, "radio.channels.manage")).toBe(true);
    // Managing channels doesn't grant moderating members.
    expect(hasCommunityPermission(manager, "radio.members.moderate")).toBe(false);
  });

  it("scopes radio permissions to the right rank tier", () => {
    const department = rankPermissionKeys("department");
    const community = rankPermissionKeys("community");

    // radio.access is department-tier: both rank scopes can grant it.
    expect(department).toContain("radio.access");
    expect(community).toContain("radio.access");
    expect(canRankGrant("radio.access", "department")).toBe(true);

    // Managing/moderating are community-tier: a department rank can't grant them.
    expect(department).not.toContain("radio.channels.manage");
    expect(department).not.toContain("radio.members.moderate");
    expect(community).toContain("radio.channels.manage");
    expect(community).toContain("radio.members.moderate");
    expect(canRankGrant("radio.channels.manage", "department")).toBe(false);
    expect(canRankGrant("radio.members.moderate", "department")).toBe(false);
    expect(canRankGrant("radio.channels.manage", "community")).toBe(true);
    expect(canRankGrant("radio.members.moderate", "community")).toBe(true);
  });

  it("scopes a department rank's radio.access to its own department", () => {
    const departmentRank: PermissionSubject = {
      ...baseSubject,
      permissions: [{ key: "radio.access", scope: "department", departmentId: "leo" }]
    };

    expect(hasDepartmentPermission(departmentRank, "radio.access", "leo")).toBe(true);
    // ...not another department, and not community-wide.
    expect(hasDepartmentPermission(departmentRank, "radio.access", "fire")).toBe(false);
    expect(hasCommunityPermission(departmentRank, "radio.access")).toBe(false);
    // A department rank holding radio.access still holds no community-tier radio perms.
    expect(holdsPermissionInAnyScope(departmentRank, "radio.channels.manage")).toBe(false);
  });

  it("denies a plain member every radio capability", () => {
    expect(holdsPermissionInAnyScope(baseSubject, "radio.access")).toBe(false);
    expect(hasCommunityPermission(baseSubject, "radio.channels.manage")).toBe(false);
    expect(hasCommunityPermission(baseSubject, "radio.members.moderate")).toBe(false);
  });
});

describe("cadCapabilities", () => {
  it("grants the owner every capability", () => {
    const caps = cadCapabilities({ ...baseSubject, accountId: "owner-1" });
    expect(Object.values(caps).every(Boolean)).toBe(true);
  });

  it("reflects only the keys a member actually holds (any scope)", () => {
    const caps = cadCapabilities({
      ...baseSubject,
      permissions: [
        { key: "cad.access", scope: "community" },
        { key: "cad.records.read", scope: "community" }
      ]
    });
    expect(caps.canAccess).toBe(true);
    expect(caps.canReadRecords).toBe(true);
    expect(caps.canDispatch).toBe(false);
    expect(caps.canManageSettings).toBe(false);
  });

  it("counts a department-scoped grant as held without granting unrelated keys", () => {
    const caps = cadCapabilities({
      ...baseSubject,
      permissions: [{ key: "cad.dispatch", scope: "department", departmentId: "leo" }]
    });
    expect(caps.canDispatch).toBe(true);
    // No cad.access grant → the member still can't open the CAD.
    expect(caps.canAccess).toBe(false);
  });

  it("grants self-dispatch from cad.calls.self without dispatcher authority", () => {
    const caps = cadCapabilities({
      ...baseSubject,
      permissions: [
        { key: "cad.access", scope: "community" },
        { key: "cad.units.manage", scope: "community" },
        { key: "cad.calls.self", scope: "community" }
      ]
    });
    expect(caps.canSelfDispatch).toBe(true);
    // Self-dispatch is not board-operate authority.
    expect(caps.canManageCalls).toBe(false);
    expect(caps.canDispatch).toBe(false);
  });

  it.each(["suspended", "removed", "banned"] as const)(
    "denies every capability to %s members",
    (status) => {
      const caps = cadCapabilities({
        ...baseSubject,
        membershipStatus: status,
        permissions: [
          { key: "cad.access", scope: "community" },
          { key: "cad.dispatch", scope: "community" }
        ]
      });
      expect(Object.values(caps).some(Boolean)).toBe(false);
    }
  );

  it("updates CAD access when cad.access is granted or removed", () => {
    const promoted = cadCapabilities({
      ...baseSubject,
      permissions: [{ key: "cad.access", scope: "community" }]
    });
    expect(promoted.canAccess).toBe(true);

    const demoted = cadCapabilities({
      ...baseSubject,
      permissions: []
    });
    expect(demoted.canAccess).toBe(false);
  });

  it("treats department-rank CAD access as enough to open the CAD", () => {
    const caps = cadCapabilities({
      ...baseSubject,
      permissions: [{ key: "cad.access", scope: "department", departmentId: "leo" }]
    });

    expect(caps.canAccess).toBe(true);
  });

  it("keeps owner CAD access even if their membership row is blocked", () => {
    const caps = cadCapabilities({
      ...baseSubject,
      accountId: "owner-1",
      membershipStatus: "removed",
      permissions: []
    });

    expect(Object.values(caps).every(Boolean)).toBe(true);
  });
});
