import {
  canRankGrant,
  permissionDefinitions,
  type PermissionDefinition,
  type PermissionGroup
} from "@open8/permissions";

import type { Rank } from "../../lib/api";

export type RankScope = "department" | "community";

type RankAccess = Pick<Rank, "isAdmin" | "permissions">;

/** Every permission a rank of this kind can have, by group, in catalog order. */
export function permissionGroups(scope: RankScope) {
  const groups = new Map<PermissionGroup, PermissionDefinition[]>();
  for (const permission of permissionDefinitions) {
    if (!canRankGrant(permission.key, scope)) continue;
    groups.set(permission.group, [...(groups.get(permission.group) ?? []), permission]);
  }
  return [...groups].map(([name, permissions]) => ({ name, permissions }));
}

/** Permissions in catalog order without repeats, so the same set always compares equal. */
export function inCatalogOrder(keys: Iterable<string>): string[] {
  const chosen = new Set(keys);
  return permissionDefinitions.flatMap(({ key }) => (chosen.has(key) ? key : []));
}

/** What a rank lets someone do that the one below it doesn't, in one line. */
export function rankSummary(rank: RankAccess, below: (RankAccess & { name: string }) | undefined): string {
  if (rank.isAdmin) return "Can do everything";
  const held = inCatalogOrder(rank.permissions);
  if (held.length === 0) return "No permissions of its own";
  if (below?.isAdmin) return `Can do less than ${below.name}`;

  const more = held.filter((key) => !below?.permissions.includes(key));
  if (below && more.length === 0) {
    return inCatalogOrder(below.permissions).length === held.length
      ? `Same as ${below.name}`
      : `Nothing ${below.name} can't do`;
  }
  const labels = more.map((key) => permissionDefinitions.find((permission) => permission.key === key)!.label);
  const shown = labels.length > 5 ? labels.slice(0, 4) : labels;
  const rest = labels.length - shown.length;
  return `${below?.permissions.length ? "Can also" : "Can"}: ${shown.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}`;
}
