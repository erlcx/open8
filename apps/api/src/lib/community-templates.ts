import { inArray } from "drizzle-orm";
import { db, schema } from "@open8/db";
import type { PermissionKey } from "@open8/permissions";

import { slugify } from "./slug";

/** The Drizzle client or a transaction handle (matches `community.ts`). */
type DatabaseLike = typeof db;

/**
 * Whole-community starter templates. Unlike the per-surface
 * record templates, a community template stands up a community's *structure* —
 * departments and ranks (with default insignia/icons from the platform asset
 * registry) — and references existing record template keys for the record
 * schemas, datasets, and license types to seed. Everything it creates is fully
 * editable afterward; starting from an empty community stays available.
 */

export interface CommunityTemplateRank {
  name: string;
  /** Administrator rank — grants every permission its scope allows. */
  isAdmin?: boolean;
  /** Department-tier permission keys this rank grants (ignored when `isAdmin`). */
  permissions?: PermissionKey[];
  /** Platform default-asset id for the rank insignia (e.g. "rank-star"). */
  iconAssetId?: string;
}

export interface CommunityTemplateDepartment {
  name: string;
  shortName: string;
  description?: string;
  callsignFormat?: string;
  color: string;
  /** Platform default-asset id for the department icon (e.g. "dept-police"). */
  iconAssetId?: string;
  /** Ranks highest → lowest. */
  ranks: CommunityTemplateRank[];
}

export interface CommunityTemplate {
  key: string;
  name: string;
  description: string;
  /** Department-less community ranks seeded below Owner, highest → lowest. */
  communityRanks?: CommunityTemplateRank[];
  departments: CommunityTemplateDepartment[];
  /** Existing `record_fields` template keys to seed. */
  recordFieldTemplateKeys?: string[];
  /** Existing `dataset` template keys to seed. */
  datasetTemplateKeys?: string[];
  /** Existing `license_type` template keys to seed. */
  licenseTemplateKeys?: string[];
}

// Common CAD permission bundles reused across ranks.
const CAD_PATROL: PermissionKey[] = ["cad.access", "cad.records.read"];
const CAD_SUPERVISOR: PermissionKey[] = [
  "cad.access",
  "cad.records.read",
  "cad.dispatch",
  "cad.units.manage",
  "cad.calls.manage",
  "cad.citations.manage",
  "cad.arrests.manage"
];
const DEPT_LEADERSHIP: PermissionKey[] = [
  ...CAD_SUPERVISOR,
  "cad.warrants.manage",
  "cad.bolos.manage",
  "cad.civilians.manage",
  "cad.vehicles.manage",
  "cms.members.read",
  "cms.members.manage",
  "cms.ranks.manage",
  "cms.applications.review"
];
const FIRE_EMS_CREW: PermissionKey[] = ["cad.access", "cad.records.read", "cad.fire_ems.manage"];
const FIRE_EMS_LEADERSHIP: PermissionKey[] = [
  ...FIRE_EMS_CREW,
  "cad.dispatch",
  "cad.units.manage",
  "cad.calls.manage",
  "cms.members.read",
  "cms.members.manage",
  "cms.ranks.manage"
];

const POLICE_DEPARTMENT: CommunityTemplateDepartment = {
  name: "Police Department",
  shortName: "PD",
  color: "#2b4ea8",
  description: "Patrol, dispatch, and law-enforcement records.",
  callsignFormat: "1-ADAM-NN",
  iconAssetId: "dept-police",
  ranks: [
    { name: "Chief of Police", isAdmin: true, iconAssetId: "rank-star" },
    { name: "Captain", permissions: DEPT_LEADERSHIP, iconAssetId: "rank-bar-2" },
    { name: "Lieutenant", permissions: CAD_SUPERVISOR, iconAssetId: "rank-bar-1" },
    { name: "Sergeant", permissions: CAD_SUPERVISOR, iconAssetId: "rank-chevron-3" },
    { name: "Officer", permissions: CAD_PATROL, iconAssetId: "rank-chevron-1" },
    { name: "Cadet", permissions: ["cad.access"], iconAssetId: undefined }
  ]
};

const FIRE_EMS_DEPARTMENT: CommunityTemplateDepartment = {
  name: "Fire / EMS",
  shortName: "FD",
  color: "#a92b22",
  description: "Fire suppression, rescue, and emergency medical response.",
  callsignFormat: "MEDIC-NN",
  iconAssetId: "dept-fire",
  ranks: [
    { name: "Fire Chief", isAdmin: true, iconAssetId: "rank-star" },
    { name: "Captain", permissions: FIRE_EMS_LEADERSHIP, iconAssetId: "rank-bar-2" },
    { name: "Lieutenant", permissions: FIRE_EMS_CREW, iconAssetId: "rank-bar-1" },
    { name: "Firefighter / EMT", permissions: FIRE_EMS_CREW, iconAssetId: "rank-chevron-1" },
    { name: "Probationary", permissions: ["cad.access"], iconAssetId: undefined }
  ]
};

const ALL_RECORD_FIELDS = [
  "character-standard",
  "vehicle-standard",
  "citation-standard",
  "warrant-standard",
  "arrest-standard"
];
const ALL_DATASETS = ["penal-code-common", "ten-codes-standard"];

export const COMMUNITY_TEMPLATES: CommunityTemplate[] = [
  {
    key: "full-first-response",
    name: "Full first response",
    description:
      "Everything a police + fire/EMS roleplay community needs to start right away.",
    communityRanks: [
      { name: "Administrator", isAdmin: true, iconAssetId: "rank-star" },
      {
        name: "Moderator",
        permissions: ["cms.members.read", "cms.members.manage", "cms.applications.review"],
        iconAssetId: "rank-bar-1"
      }
    ],
    departments: [POLICE_DEPARTMENT, FIRE_EMS_DEPARTMENT],
    recordFieldTemplateKeys: ALL_RECORD_FIELDS,
    datasetTemplateKeys: ALL_DATASETS,
    licenseTemplateKeys: ["license-driver", "license-ccw"]
  },
  {
    key: "law-enforcement",
    name: "Law enforcement only",
    description:
      "A single police department and civilian records for a LEO-focused server.",
    departments: [POLICE_DEPARTMENT],
    recordFieldTemplateKeys: ALL_RECORD_FIELDS,
    datasetTemplateKeys: ALL_DATASETS,
    licenseTemplateKeys: ["license-driver"]
  }
];

export function findCommunityTemplate(key: string): CommunityTemplate | undefined {
  return COMMUNITY_TEMPLATES.find((template) => template.key === key);
}

/** Lightweight, safe-to-expose summaries for the pre-creation template picker. */
export function communityTemplateSummaries() {
  return COMMUNITY_TEMPLATES.map((template) => ({
    key: template.key,
    name: template.name,
    description: template.description,
    departments: template.departments.map((department) => ({
      name: department.name,
      shortName: department.shortName,
      rankCount: department.ranks.length
    })),
    communityRankCount: template.communityRanks?.length ?? 0,
    recordTypes: (template.recordFieldTemplateKeys ?? []).map((key) => key.replace("-standard", "")),
    datasetCount: template.datasetTemplateKeys?.length ?? 0,
    licenseTypeCount: template.licenseTemplateKeys?.length ?? 0
  }));
}

/** All template keys referenced across all community templates, by category — used
 * to gather the record templates a community template will apply post-create. */
export function referencedTemplateKeys(template: CommunityTemplate): string[] {
  return [
    ...(template.recordFieldTemplateKeys ?? []),
    ...(template.datasetTemplateKeys ?? []),
    ...(template.licenseTemplateKeys ?? [])
  ];
}

/**
 * Seed a community template's departments + ranks inside the create transaction.
 * Default insignia/icons resolve from the platform default-asset registry by id;
 * a missing asset just leaves the icon null. Community ranks slot between Owner
 * (position 0) and Everyone (1000); department ranks are ordered within each
 * department. Returns nothing — the record schemas/datasets/licenses are applied
 * after commit via the reusable `applyTemplate`.
 */
export async function seedCommunityTemplateStructure(
  tx: DatabaseLike,
  template: CommunityTemplate
): Promise<void> {
  const assetIds = new Set<string>();
  for (const rank of template.communityRanks ?? []) {
    if (rank.iconAssetId) assetIds.add(rank.iconAssetId);
  }
  for (const department of template.departments) {
    if (department.iconAssetId) assetIds.add(department.iconAssetId);
    for (const rank of department.ranks) {
      if (rank.iconAssetId) assetIds.add(rank.iconAssetId);
    }
  }

  const urlByAsset = new Map<string, string>();
  if (assetIds.size > 0) {
    const assets = await tx
      .select({ id: schema.platformImageAssets.id, url: schema.platformImageAssets.url })
      .from(schema.platformImageAssets)
      .where(inArray(schema.platformImageAssets.id, [...assetIds]));
    for (const asset of assets) urlByAsset.set(asset.id, asset.url);
  }

  const iconUrl = (assetId?: string) => (assetId ? urlByAsset.get(assetId) ?? null : null);

  // Community ranks: positions 100, 200, … (between Owner=0 and Everyone=1000).
  let communityPosition = 100;
  for (const rank of template.communityRanks ?? []) {
    await tx.insert(schema.ranks).values({
      name: rank.name,
      position: communityPosition,
      iconUrl: iconUrl(rank.iconAssetId),
      permissions: rank.isAdmin ? [] : rank.permissions ?? [],
      isAdmin: rank.isAdmin ?? false
    });
    communityPosition += 100;
  }

  const usedSlugs = new Set<string>();
  for (const department of template.departments) {
    const base = slugify(department.shortName) || slugify(department.name) || "department";
    let slug = base;
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${base}-${suffix++}`;
    }
    usedSlugs.add(slug);

    const [created] = await tx
      .insert(schema.departments)
      .values({
        name: department.name,
        shortName: department.shortName,
        color: department.color,
        slug,
        callsignFormat: department.callsignFormat ?? null,
        iconUrl: iconUrl(department.iconAssetId),
        description: department.description ?? null
      })
      .returning();

    let rankPosition = 0;
    for (const rank of department.ranks) {
      await tx.insert(schema.ranks).values({
        departmentId: created.id,
        name: rank.name,
        position: rankPosition,
        iconUrl: iconUrl(rank.iconAssetId),
        permissions: rank.isAdmin ? [] : rank.permissions ?? [],
        isAdmin: rank.isAdmin ?? false
      });
      rankPosition += 10;
    }
  }
}
