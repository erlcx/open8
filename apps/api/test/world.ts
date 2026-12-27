import type { PermissionKey } from "@open8/permissions";

import type { TestApi } from "./harness";

/** Every kind of caller the access rules tell apart. */
export const roles = [
  "owner",
  "admin",
  "auditor",
  "lead",
  "officer",
  "member",
  "suspended",
  "banned",
  "outsider"
] as const;

export type Role = (typeof roles)[number];

/**
 * The community, with a member for each role:
 * - `admin` holds a community rank with the Administrator flag
 * - `auditor` holds a community rank that only grants the audit log
 * - `lead` and `officer` hold department ranks in Patrol
 * - `member` has no rank, `outsider` never joined
 */
export async function createWorld(api: TestApi) {
  const { must, signUp } = api;
  for (const role of roles) await signUp(role);

  await must("owner", "POST", "/v1/community", {
    name: "Test County",
    timezone: "UTC",
    accessMode: "public"
  });

  const memberIds = {} as Record<Exclude<Role, "owner" | "outsider">, string>;
  for (const role of roles) {
    if (role === "owner" || role === "outsider") continue;
    memberIds[role] = (await must(role, "POST", `/v1/join`)).member.id;
  }

  const { department: patrol } = await must("owner", "POST", `/v1/departments`, {
    name: "Patrol",
    shortName: "PTL"
  });
  const { department: fire } = await must("owner", "POST", `/v1/departments`, {
    name: "Fire",
    shortName: "FD"
  });

  async function giveRank(
    role: keyof typeof memberIds,
    rank: { name: string; permissions: PermissionKey[]; isAdmin?: boolean; departmentId?: string }
  ) {
    if (rank.departmentId) {
      await must(
        "owner",
        "POST",
        `/v1/departments/${rank.departmentId}/members/${memberIds[role]}`
      );
    }
    const created = await must("owner", "POST", `/v1/ranks`, rank);
    await must("owner", "POST", `/v1/ranks/${created.rank.id}/members/${memberIds[role]}`);
    return created.rank.id as string;
  }

  const rankIds = {
    admin: await giveRank("admin", { name: "Administrator", permissions: [], isAdmin: true }),
    auditor: await giveRank("auditor", { name: "Auditor", permissions: ["cms.audit.read"] }),
    lead: await giveRank("lead", {
      name: "Chief",
      departmentId: patrol.id,
      permissions: [
        "cms.departments.read",
        "cms.departments.manage",
        "cms.ranks.manage",
        "cms.members.read",
        "cms.members.manage",
        "cms.applications.review",
        "cms.warnings.manage"
      ]
    }),
    officer: await giveRank("officer", {
      name: "Officer",
      departmentId: patrol.id,
      permissions: ["cad.access", "cad.units.manage", "cad.records.read", "radio.access"]
    })
  };

  await must("owner", "POST", `/v1/members/${memberIds.suspended}/suspend`);
  await must("owner", "POST", `/v1/members/${memberIds.banned}/ban`);

  return { patrol, fire, memberIds, rankIds };
}

export type World = Awaited<ReturnType<typeof createWorld>>;
