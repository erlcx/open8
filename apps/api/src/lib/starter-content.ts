import { db, schema, type DbExecutor } from "@open8/db";
import type { PermissionKey } from "@open8/permissions";
import { departmentColors, type DepartmentTemplate } from "@open8/types";

import { slugify, uniqueSlug } from "./slug";

/**
 * What a new site starts with: the departments its owner ticked, two staff ranks, and radio
 * channels. All of it is ordinary content that can be edited or deleted afterwards.
 */

interface StarterRank {
  name: string;
  /** Grants every permission its scope allows. */
  isAdmin?: boolean;
  permissions?: PermissionKey[];
  /** Insignia from the built-in assets. */
  insignia?: string;
}

interface StarterDepartment {
  key: string;
  name: string;
  shortName: string;
  callsignFormat: string;
  color: string;
  /** A built-in crest, for the kinds that have one. */
  icon?: string;
  /** Highest first. */
  ranks: StarterRank[];
}

// Each rung holds everything the one below it does.
const RECRUIT: PermissionKey[] = [
  "cad.access",
  "cad.records.read",
  "cad.units.manage",
  "cad.calls.self",
  "radio.access"
];
const OFFICER: PermissionKey[] = [
  ...RECRUIT,
  "cad.citations.manage",
  "cad.arrests.manage",
  "cad.bolos.manage"
];
const SUPERVISOR: PermissionKey[] = [
  ...OFFICER,
  "cms.departments.read",
  "cms.members.read",
  "cad.dispatch",
  "cad.calls.manage",
  "cad.warrants.manage",
  "cad.vehicles.manage"
];
const CREW: PermissionKey[] = [...RECRUIT, "cad.fire_ems.manage"];
const CREW_SUPERVISOR: PermissionKey[] = [
  ...CREW,
  "cms.departments.read",
  "cms.members.read",
  "cad.dispatch",
  "cad.calls.manage"
];
const DISPATCHER: PermissionKey[] = [...RECRUIT, "cad.dispatch", "cad.calls.manage", "cad.bolos.manage"];
const COMMAND: PermissionKey[] = [
  "cms.members.manage",
  "cms.activity.manage",
  "cms.warnings.manage",
  "cms.ranks.manage",
  "cms.applications.review"
];

const DEPARTMENTS: StarterDepartment[] = [
  {
    key: "police",
    name: "Police Department",
    shortName: "PD",
    callsignFormat: "1A-NN",
    color: departmentColors[0],
    icon: "dept-police",
    ranks: [
      { name: "Chief of Police", isAdmin: true, insignia: "rank-star" },
      { name: "Captain", permissions: [...SUPERVISOR, ...COMMAND], insignia: "rank-bar-2" },
      { name: "Lieutenant", permissions: SUPERVISOR, insignia: "rank-bar-1" },
      { name: "Sergeant", permissions: SUPERVISOR, insignia: "rank-chevron-3" },
      { name: "Officer", permissions: OFFICER, insignia: "rank-chevron-1" },
      { name: "Cadet", permissions: RECRUIT }
    ]
  },
  {
    key: "sheriff",
    name: "Sheriff's Office",
    shortName: "SO",
    callsignFormat: "S-NNN",
    color: departmentColors[1],
    ranks: [
      { name: "Sheriff", isAdmin: true, insignia: "rank-star" },
      { name: "Undersheriff", permissions: [...SUPERVISOR, ...COMMAND], insignia: "rank-bar-2" },
      { name: "Lieutenant", permissions: SUPERVISOR, insignia: "rank-bar-1" },
      { name: "Sergeant", permissions: SUPERVISOR, insignia: "rank-chevron-3" },
      { name: "Deputy", permissions: OFFICER, insignia: "rank-chevron-1" },
      { name: "Reserve Deputy", permissions: RECRUIT }
    ]
  },
  {
    key: "fire",
    name: "Fire & EMS",
    shortName: "FD",
    callsignFormat: "M-NN",
    color: departmentColors[2],
    icon: "dept-fire",
    ranks: [
      { name: "Fire Chief", isAdmin: true, insignia: "rank-star" },
      { name: "Captain", permissions: [...CREW_SUPERVISOR, ...COMMAND], insignia: "rank-bar-2" },
      { name: "Lieutenant", permissions: CREW_SUPERVISOR, insignia: "rank-bar-1" },
      { name: "Firefighter / EMT", permissions: CREW, insignia: "rank-chevron-1" },
      { name: "Probationary", permissions: CREW }
    ]
  },
  {
    key: "dispatch",
    name: "Dispatch",
    shortName: "DISP",
    callsignFormat: "D-NN",
    color: departmentColors[3],
    icon: "dept-dispatch",
    ranks: [
      { name: "Communications Director", isAdmin: true, insignia: "rank-star" },
      {
        name: "Lead Dispatcher",
        permissions: [...DISPATCHER, ...COMMAND, "cms.departments.read", "cms.members.read"],
        insignia: "rank-bar-1"
      },
      { name: "Dispatcher", permissions: DISPATCHER, insignia: "rank-chevron-1" },
      { name: "Trainee", permissions: DISPATCHER }
    ]
  },
  {
    key: "transport",
    name: "Department of Transportation",
    shortName: "DOT",
    callsignFormat: "T-NN",
    color: departmentColors[5],
    ranks: [
      { name: "Director", isAdmin: true, insignia: "rank-star" },
      {
        name: "Supervisor",
        permissions: [...RECRUIT, ...COMMAND, "cms.departments.read", "cms.members.read"],
        insignia: "rank-bar-1"
      },
      { name: "Technician", permissions: RECRUIT, insignia: "rank-chevron-1" },
      { name: "Trainee", permissions: RECRUIT }
    ]
  }
];

const STAFF_RANKS: StarterRank[] = [
  { name: "Administrator", isAdmin: true, insignia: "rank-star" },
  {
    name: "Moderator",
    permissions: [
      "cms.departments.read",
      "cms.members.read",
      "cms.members.manage",
      "cms.activity.manage",
      "cms.warnings.manage",
      "cms.applications.manage"
    ],
    insignia: "rank-bar-1"
  }
];

/** Applied once the site exists; see `applyTemplate`. */
export const STARTER_TEMPLATE_KEYS = [
  "character-standard",
  "vehicle-standard",
  "citation-standard",
  "warrant-standard",
  "arrest-standard",
  "penal-code-common",
  "ten-codes-standard",
  "license-driver",
  "license-ccw"
];

/** Finds the address of a built-in crest or insignia. */
async function loadImages(tx: DbExecutor) {
  const assets = await tx.select().from(schema.platformImageAssets);
  return (id?: string) => assets.find((asset) => asset.id === id)?.url ?? null;
}

export async function departmentTemplates(): Promise<DepartmentTemplate[]> {
  const image = await loadImages(db);
  return DEPARTMENTS.map(({ key, name, shortName, callsignFormat, color, icon, ranks }) => ({
    key,
    name,
    shortName,
    callsignFormat,
    color,
    iconUrl: image(icon),
    ranks: ranks.map((rank) => ({ name: rank.name, iconUrl: image(rank.insignia) }))
  }));
}

export const isDepartmentTemplate = (key: string) =>
  DEPARTMENTS.some((department) => department.key === key);

/** The departments the owner picked, as they renamed them, and the staff ranks. */
async function createStarterDepartments(
  tx: DbExecutor,
  chosen: { template: string; name: string; shortName: string }[]
) {
  const image = await loadImages(tx);
  const rankRow = (rank: StarterRank) => ({
    name: rank.name,
    iconUrl: image(rank.insignia),
    permissions: rank.permissions ?? [],
    isAdmin: rank.isAdmin ?? false
  });

  // Between Owner at 0 and Everyone at 1000.
  await tx
    .insert(schema.ranks)
    .values(STAFF_RANKS.map((rank, index) => ({ ...rankRow(rank), position: (index + 1) * 100 })));

  const slugs = new Set<string>();
  const created = [];
  for (const { template, name, shortName } of chosen) {
    const source = DEPARTMENTS.find((department) => department.key === template)!;
    const slug = await uniqueSlug(slugify(shortName) || name, async (candidate) => slugs.has(candidate));
    slugs.add(slug);
    const [department] = await tx
      .insert(schema.departments)
      .values({
        name,
        shortName,
        slug,
        color: source.color,
        callsignFormat: source.callsignFormat,
        iconUrl: image(source.icon)
      })
      .returning();
    const ranks = await tx
      .insert(schema.ranks)
      .values(
        source.ranks.map((rank, index) => ({
          ...rankRow(rank),
          departmentId: department.id,
          position: index * 10
        }))
      )
      .returning();
    created.push({ template, department, ranks });
  }
  return created;
}

async function createStarterChannels(
  tx: DbExecutor,
  actorAccountId: string,
  templates: string[]
) {
  const names = ["Dispatch", "Tac 1", "Tac 2", ...(templates.includes("fire") ? ["Fireground"] : [])];
  await tx.insert(schema.radioChannels).values(
    names.map((name, position) => ({
      name,
      slug: slugify(name),
      position,
      transmitMode: "single" as const,
      isDefault: position === 0,
      createdByAccountId: actorAccountId
    }))
  );
}

/** Everything a new site starts with, except what {@link STARTER_TEMPLATE_KEYS} adds after. */
export async function createStarterContent(
  tx: DbExecutor,
  actorAccountId: string,
  chosen: { template: string; name: string; shortName: string }[]
) {
  await createStarterChannels(
    tx,
    actorAccountId,
    chosen.map(({ template }) => template)
  );
  return createStarterDepartments(tx, chosen);
}
