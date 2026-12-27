/**
 * Dev-only data seeder. Interactively creates one fully-populated community owned
 * by an existing registered user and fills it with believable demo data across the
 * whole platform — members, departments, ranks, datasets + record schemas,
 * characters/vehicles/licenses, citations/warrants/arrests, application forms +
 * responses, documents, announcements, and an audit trail.
 *
 * Run with `pnpm db:seed` (root) or `pnpm --filter @open8/api seed`.
 *
 * It generates NO images. Member rosters are filled with synthetic user +
 * platform_account rows; you can dev-login as any of them by their printed id.
 * Everything is written in a single transaction, so a failure leaves no
 * half-built community behind.
 */
import "./lib/load-env";

import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";

import { db, pool, schema } from "@open8/db";
import { rankPermissionKeys, type PermissionKey } from "@open8/permissions";
import { publicUrl } from "@open8/service-config";
import type {
  AuditActionType,
  AuditArea,
  CivilianRecordStatus,
  FieldType,
  MemberStatus,
  RecordType
} from "@open8/types";

import { TEMPLATES, type RecordFieldsTemplate, type LicenseTypeTemplate, type DatasetTemplate, type TemplateField } from "./lib/templates";
import { BUILT_IN_DATASETS } from "./lib/built-in-datasets";
import { slugify } from "./lib/slug";
import { toFieldKey } from "./lib/record-schema";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// --- tunables --------------------------------------------------------------

const MEMBER_COUNT = 24;
const APPLICANT_ONLY_COUNT = 6;
const CHARACTER_MEMBERS = 14;
const DEFAULT_COMMUNITY_NAME = "Liberty County Roleplay";

// --- tiny random utilities -------------------------------------------------

const rand = (n: number) => Math.floor(Math.random() * n);
const randInt = (min: number, max: number) => min + rand(max - min + 1);
const pick = <T>(arr: readonly T[]): T => arr[rand(arr.length)];
const chance = (p: number) => Math.random() < p;
const sample = <T>(arr: readonly T[], n: number): T[] => {
  const copy = [...arr];
  const out: T[] = [];
  while (out.length < n && copy.length) out.push(copy.splice(rand(copy.length), 1)[0]);
  return out;
};

const DAY = 86_400_000;
const daysAgo = (d: number) => new Date(Date.now() - d * DAY);
const daysFromNow = (d: number) => new Date(Date.now() + d * DAY);
const isoDate = (date: Date) => date.toISOString().slice(0, 10);

/** Slugify against an in-memory set, suffixing -2, -3, … on collision. */
function makeSlugger() {
  const taken = new Set<string>();
  return (base: string) => {
    const root = slugify(base) || "item";
    let candidate = root;
    let suffix = 1;
    while (taken.has(candidate)) {
      suffix += 1;
      const tail = `-${suffix}`;
      candidate = `${root.slice(0, 40 - tail.length)}${tail}`;
    }
    taken.add(candidate);
    return candidate;
  };
}

// --- content pools ---------------------------------------------------------

const FIRST_NAMES = ["Marcus", "Elena", "Darnell", "Priya", "Logan", "Sofia", "Andre", "Mei", "Connor", "Aaliyah", "Diego", "Hannah", "Tariq", "Nina", "Wyatt", "Camila", "Jonas", "Yara", "Pierce", "Ines", "Cole", "Naomi", "Bram", "Talia", "Quentin", "Rosa", "Felix", "Dana", "Otis", "Lena"];
const LAST_NAMES = ["Bell", "Vasquez", "Okafor", "Sharma", "Reyes", "Lindqvist", "Whitaker", "Tanaka", "Doyle", "Carmichael", "Santos", "Novak", "Hassan", "Petrov", "Kowalski", "Mercer", "Abara", "Lindgren", "Castillo", "Frost", "Beaumont", "Holloway", "Nakamura", "Sorensen"];
const STREETS = ["Academy Place", "Arbor Lane", "Fairfax Road", "Grand Avenue", "Independence Parkway", "Liberty Way", "Maple Street", "Orchard Boulevard", "Pineview Circle", "Riverside Drive", "Sandstone Road", "Vine Street"];
const OCCUPATIONS = ["Mechanic", "Nurse", "Cashier", "Software Tester", "Bus Driver", "Chef", "Teacher", "Electrician", "Realtor", "Welder", "Barista", "Unemployed", "Paramedic", "Store Clerk"];
const VEHICLES: ReadonlyArray<readonly [string, string]> = [["Ford", "Crown Victoria"], ["Chevrolet", "Tahoe"], ["Dodge", "Charger"], ["Toyota", "Camry"], ["Honda", "Civic"], ["Ford", "F-150"], ["Tesla", "Model 3"], ["Subaru", "Outback"], ["Jeep", "Wrangler"], ["BMW", "3 Series"], ["Nissan", "Altima"], ["GMC", "Sierra"], ["Hyundai", "Elantra"], ["Chevrolet", "Impala"]];
const COLORS = ["Black", "White", "Silver", "Blue", "Red", "Gray", "Green", "Dark Blue", "Maroon", "Beige"];
const LOCATIONS = ["Freedom Avenue", "Highway 2 bridge", "Highway 55 northbound", "Independence Parkway", "Industrial Road", "Justice Circle", "Maple Street", "Oak Valley Drive", "Oceanside Drive", "Rockport Road", "Virginia Avenue", "Bulletin Avenue parking lot"];
const JUDGES = ["Hon. R. Calloway", "Hon. M. Whitfield", "Hon. S. Park", "Hon. D. Ferreira", "Hon. L. Abernathy"];
const BUSINESS_NAMES = ["Bell Auto Repair", "Harborline Logistics", "Greenway Catering", "Capitol Security LLC", "Riverside Towing", "Vinewood Realty"];
const BUSINESS_TYPES = ["Automotive", "Logistics", "Food Service", "Private Security", "Towing", "Real Estate"];
const NOTES = ["Cooperative during the stop.", "Has prior contact with the department.", "Flagged for follow-up.", "No issues to report.", "Requested a supervisor on scene."];
const NARRATIVES = ["Subject was detained without incident after a brief foot pursuit.", "Traffic stop escalated when contraband was observed in plain view.", "Responding to a disturbance call, officers located the subject nearby.", "Subject was uncooperative and resisted being placed in cuffs."];
const SHORT_TEXTS = ["Liberty County", "Eastern (UTC-5)", "About a year", "Weekends mostly", "Roughly 10 hours", "Pacific (UTC-8)"];
const PARAGRAPHS = ["I've been roleplaying in ER:LC for a while and I'm looking for a serious, active community to call home. I value realism and good radio discipline.", "I want to join because the department has a great reputation for fair leadership and I'd like to grow into a supervisory role over time.", "I have prior experience as a dispatcher in another server and I'm comfortable juggling multiple units and calls at once.", "Looking to get more involved on the civilian side, run a small business, and take part in community events."];

const memberStatusPool: MemberStatus[] = [
  ...Array<MemberStatus>(18).fill("active"),
  ...Array<MemberStatus>(2).fill("suspended"),
  ...Array<MemberStatus>(2).fill("removed"),
  ...Array<MemberStatus>(2).fill("banned")
];

// --- department blueprints -------------------------------------------------

interface DeptBlueprint {
  name: string;
  shortName: string;
  color: string;
  callsignFormat: string;
  description: string;
  ranks: string[];
}

const DEPARTMENTS: DeptBlueprint[] = [
  {
    name: "Liberty Police Department",
    shortName: "LCPD",
    color: "#2b4ea8",
    callsignFormat: "1A-NN",
    description: "Primary municipal law enforcement for Liberty City and surrounding precincts.",
    ranks: ["Chief of Police", "Deputy Chief", "Captain", "Lieutenant", "Sergeant", "Senior Officer", "Police Officer", "Cadet"]
  },
  {
    name: "Sheriff's Office",
    shortName: "LCSO",
    color: "#7c5b1b",
    callsignFormat: "S-NNN",
    description: "County-wide patrol, court security, and corrections for unincorporated Liberty County.",
    ranks: ["Sheriff", "Undersheriff", "Captain", "Lieutenant", "Deputy Sergeant", "Senior Deputy", "Deputy", "Reserve Deputy"]
  },
  {
    name: "Fire & EMS",
    shortName: "LCFD",
    color: "#a92b22",
    callsignFormat: "M-NN",
    description: "Fire suppression, rescue, and emergency medical services across the county.",
    ranks: ["Fire Chief", "Assistant Chief", "Battalion Captain", "Lieutenant", "Engineer", "Firefighter / EMT", "Probationary"]
  },
  {
    name: "Communications",
    shortName: "DISP",
    color: "#5a4a94",
    callsignFormat: "D-NN",
    description: "Centralized dispatch coordinating units, calls, and radio traffic for all departments.",
    ranks: ["Comms Director", "Lead Dispatcher", "Dispatcher", "Trainee Dispatcher"]
  }
];

const DEPT_PERMS = rankPermissionKeys("department");
const has = (key: PermissionKey) => DEPT_PERMS.includes(key);

/** Hours a week a department rank asks for: the lower half of the ladder patrols, the lowest rank least. */
function deptRankHours(level: number, total: number): number | null {
  if (level === total - 1) return 1;
  return level >= total / 2 ? 3 : null;
}

/** Permissions for a department rank by its depth in the ladder (0 = highest). */
function deptRankPerms(level: number, total: number): PermissionKey[] {
  const ratio = total <= 1 ? 0 : level / (total - 1);
  const keys: PermissionKey[] = [];
  const add = (key: PermissionKey) => {
    if (has(key) && !keys.includes(key)) keys.push(key);
  };

  // Everyone in a department can at least see it and open the CAD.
  add("cms.departments.read");
  add("cad.access");
  add("cad.records.read");

  if (ratio <= 0.7) {
    add("cms.members.read");
    add("cad.units.manage");
    add("cad.citations.manage");
  }
  if (ratio <= 0.5) {
    add("cms.members.manage");
    add("cms.applications.review");
    add("cms.warnings.manage");
    add("cad.dispatch");
    add("cad.calls.manage");
    add("cad.arrests.manage");
    add("cad.vehicles.manage");
  }
  if (ratio <= 0.25) {
    add("cms.departments.manage");
    add("cms.applications.edit");
    add("cad.bolos.manage");
    add("cad.warrants.manage");
    add("cad.civilians.manage");
  }
  if (level === 0) {
    add("cms.ranks.manage");
  }
  return keys;
}

// Community-tier rank presets (department-less community ranks).
const COMMUNITY_MANAGER_PERMS: PermissionKey[] = [
  "cms.community.update", "cms.members.read", "cms.members.manage",
  "cms.departments.read", "cms.departments.manage", "cms.ranks.manage", "cms.discord.manage",
  "cms.applications.read", "cms.applications.manage", "cms.records.schema.read", "cms.records.schema.manage",
  "cms.records.datasets.read", "cms.records.datasets.manage", "cms.records.read", "cms.records.manage",
  "cms.documents.read", "cms.documents.manage", "cms.announcements.read", "cms.announcements.manage",
  "cms.audit.read", "cms.warnings.manage"
];
const MODERATOR_PERMS: PermissionKey[] = [
  "cms.members.read", "cms.members.manage", "cms.applications.read",
  "cms.documents.read", "cms.announcements.read", "cms.audit.read", "cms.warnings.manage"
];

// --- value generators ------------------------------------------------------

const pruned = (record: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(record).filter(([, v]) => v !== undefined && v !== null && v !== ""));

function characterValues(): Record<string, unknown> {
  const age = randInt(18, 65);
  return pruned({
    date_of_birth: isoDate(daysAgo(age * 365 + rand(365))),
    gender: pick(["male", "female", "non_binary", "undisclosed"]),
    address: `${randInt(100, 9999)} ${pick(STREETS)}`,
    phone_number: `(555) ${String(randInt(200, 999))}-${String(randInt(0, 9999)).padStart(4, "0")}`,
    occupation: pick(OCCUPATIONS),
    height: `${randInt(5, 6)}'${rand(12)}"`,
    weight: randInt(120, 240),
    notes: chance(0.3) ? pick(NOTES) : undefined
  });
}

function plateGen(used: Set<string>): string {
  const letters = "ABCDEFGHJKLMNPRSTUVWXYZ";
  for (;;) {
    const plate = `${pick([...letters])}${pick([...letters])}${pick([...letters])}${String(randInt(100, 999))}`;
    if (!used.has(plate)) {
      used.add(plate);
      return plate;
    }
  }
}

function vehicleValues(): Record<string, unknown> {
  const [make, model] = pick(VEHICLES);
  return pruned({
    make,
    model,
    color: pick(COLORS),
    year: randInt(2001, 2025),
    registration_status: pick(["registered", "registered", "registered", "expired", "unregistered", "stolen"]),
    insured: chance(0.7),
    vin: Array.from({ length: 17 }, () => pick([..."ABCDEFGHJKLMNPRSTUVWXYZ0123456789"])).join("")
  });
}

function licenseValuesFor(templateKey: string): Record<string, unknown> {
  switch (templateKey) {
    case "license-driver":
      return pruned({
        license_class: pick(["c", "c", "m", "b", "a"]),
        endorsements: sample(["motorcycle", "cdl", "hazmat", "passenger"], rand(3)),
        restrictions: chance(0.3) ? "Corrective lenses required" : undefined
      });
    case "license-ccw":
      return pruned({
        permit_number: `CCW-${String(randInt(10000, 99999))}`,
        weapon_types: sample(["handgun", "rifle", "shotgun"], randInt(1, 3)),
        training_completed: true,
        training_date: isoDate(daysAgo(randInt(30, 700)))
      });
    case "license-hunting":
      return pruned({
        season: pick(["spring", "fall", "year_round"]),
        game_types: sample(["deer", "turkey", "waterfowl", "small_game"], randInt(1, 4)),
        tag_number: `TAG-${String(randInt(1000, 9999))}`
      });
    case "license-business":
      return pruned({
        business_name: pick(BUSINESS_NAMES),
        business_type: pick(BUSINESS_TYPES),
        ein: `${String(randInt(10, 99))}-${String(randInt(1000000, 9999999))}`
      });
    default:
      return {};
  }
}

/** Generate a plausible value for an arbitrary field definition (used for form answers). */
function randomFieldValue(field: { type: FieldType; config: Record<string, unknown> }): unknown {
  switch (field.type) {
    case "text":
      return field.config.multiline ? pick(PARAGRAPHS) : pick(SHORT_TEXTS);
    case "number":
      return randInt(1, 40);
    case "money":
      return pick([100, 250, 500, 1000]);
    case "date":
      return isoDate(daysAgo(randInt(0, 3650)));
    case "boolean":
      return chance(0.5);
    case "select": {
      const options = (field.config.options as { value: string }[] | undefined) ?? [];
      if (options.length === 0) return undefined;
      if (field.config.multiple) return sample(options, randInt(1, options.length)).map((o) => o.value);
      return pick(options).value;
    }
    default:
      return undefined; // lookup / image
  }
}

// --- schema helpers --------------------------------------------------------

interface FieldSpec {
  key?: string;
  label: string;
  type: FieldType;
  required?: boolean;
  helpText?: string | null;
  config?: Record<string, unknown>;
  lookup?: TemplateField["lookup"];
}

type FieldRow = typeof schema.recordFieldDefinitions.$inferSelect;

async function insertFields(
  tx: Tx,
  scope: { recordType: RecordType; targetId: string | null },
  specs: FieldSpec[],
  lookupDatasetId?: string
): Promise<FieldRow[]> {
  const used = new Set<string>();
  const rows: FieldRow[] = [];
  let position = 0;
  for (const spec of specs) {
    let key = spec.key ?? toFieldKey(spec.label);
    if (used.has(key)) {
      let i = 2;
      while (used.has(`${key}_${i}`)) i += 1;
      key = `${key}_${i}`;
    }
    used.add(key);

    const config =
      spec.type === "lookup" && spec.lookup
        ? { datasetId: lookupDatasetId, autoFill: spec.lookup.autoFill ?? [] }
        : spec.config ?? {};

    const [row] = await tx
      .insert(schema.recordFieldDefinitions)
      .values({
        recordType: scope.recordType,
        targetId: scope.targetId,
        key,
        label: spec.label,
        type: spec.type,
        required: spec.required ?? false,
        helpText: spec.helpText ?? null,
        config,
        position: position++,
        system: false
      })
      .returning();
    rows.push(row);
  }
  return rows;
}

function templateFieldsToSpecs(fields: TemplateField[]): FieldSpec[] {
  return fields.map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type,
    required: f.required,
    helpText: f.helpText ?? null,
    config: f.config,
    lookup: f.lookup
  }));
}

const recordTemplate = (key: string) =>
  TEMPLATES.find((t) => t.category === "record_fields" && t.key === key) as RecordFieldsTemplate;
const licenseTemplate = (key: string) =>
  TEMPLATES.find((t) => t.category === "license_type" && t.key === key) as LicenseTypeTemplate;
const datasetTemplate = (key: string) =>
  TEMPLATES.find((t) => t.category === "dataset" && t.key === key) as DatasetTemplate;

// --- prompts ---------------------------------------------------------------

interface OwnerAccount {
  id: string;
  displayName: string;
  robloxUsername: string | null;
  userId: string;
}

/** Resolve a SEED_OWNER ref: a 1-based index, account id, user id, or Roblox username. */
function matchOwner(accounts: OwnerAccount[], ref: string): OwnerAccount | undefined {
  if (/^\d+$/.test(ref)) {
    const index = Number(ref);
    if (index >= 1 && index <= accounts.length) return accounts[index - 1];
  }
  const lower = ref.toLowerCase();
  return accounts.find(
    (a) => a.id === ref || a.userId === ref || (a.robloxUsername ?? "").toLowerCase() === lower
  );
}

/**
 * Decide which user owns the community and what it's called. Interactive on a
 * TTY; otherwise (CI / piped input) driven by SEED_OWNER + SEED_NAME, falling
 * back to the first account and the default name so it never hangs on EOF.
 */
async function resolveInputs(): Promise<{ owner: OwnerAccount; communityName: string }> {
  const accounts: OwnerAccount[] = await db
    .select({
      id: schema.platformAccounts.id,
      displayName: schema.platformAccounts.displayName,
      robloxUsername: schema.platformAccounts.robloxUsername,
      userId: schema.platformAccounts.userId
    })
    .from(schema.platformAccounts)
    .orderBy(schema.platformAccounts.createdAt);

  if (accounts.length === 0) {
    console.error(
      "\n✗ No registered users found. Start the apps and dev-login once (AUTH_DEV_LOGIN=true),\n  then re-run the seed so there is an account to own the community.\n"
    );
    process.exit(1);
  }

  const envOwner = process.env.SEED_OWNER?.trim();
  const envName = process.env.SEED_NAME?.trim();

  let owner: OwnerAccount | undefined;
  if (envOwner) {
    owner = matchOwner(accounts, envOwner);
    if (!owner) {
      console.error(
        `\n✗ SEED_OWNER "${envOwner}" didn't match any registered user (use a 1-based index, account id, user id, or Roblox username).\n`
      );
      process.exit(1);
    }
  }
  let communityName = envName ?? "";

  // Prompt for anything still missing — but only when attached to a real TTY,
  // since piped stdin reaches EOF and never resolves the question.
  if ((!owner || !communityName) && stdin.isTTY) {
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      if (!owner) {
        console.log("\nRegistered users:");
        accounts.forEach((a, i) => {
          console.log(`  [${i + 1}] ${a.displayName}  @${a.robloxUsername ?? "?"}  (id ${a.userId})`);
        });
        while (!owner) {
          const answer = (await rl.question(`\nSelect the community owner [1-${accounts.length}] (default 1): `)).trim();
          const index = answer === "" ? 0 : Number(answer) - 1;
          if (Number.isInteger(index) && index >= 0 && index < accounts.length) {
            owner = accounts[index];
          } else {
            console.log("  Please enter a number from the list.");
          }
        }
      }
      if (!communityName) {
        const answer = (await rl.question(`Community name (default "${DEFAULT_COMMUNITY_NAME}"): `)).trim();
        communityName = answer || DEFAULT_COMMUNITY_NAME;
      }
    } finally {
      rl.close();
    }
  }

  // Non-TTY fallbacks so piping / CI never hangs waiting on input.
  if (!owner) {
    owner = accounts[0];
    console.log(`(non-interactive) Owner defaulted to ${owner.displayName} — set SEED_OWNER to choose another.`);
  }
  if (!communityName) communityName = DEFAULT_COMMUNITY_NAME;

  return { owner, communityName };
}

// --- main seeding ----------------------------------------------------------

async function main() {
  const { owner, communityName } = await resolveInputs();

  if (await db.query.community.findFirst()) {
    console.error("\n✗ This database already has a community. Run `pnpm db:reset` first.\n");
    process.exit(1);
  }

  const takenUserIds = new Set(
    (await db.select({ id: schema.user.id }).from(schema.user)).map((r) => r.id)
  );

  const nextUserId = () => {
    for (;;) {
      const id = String(randInt(100_000_000, 3_999_999_999));
      if (!takenUserIds.has(id)) {
        takenUserIds.add(id);
        return id;
      }
    }
  };

  const counts: Record<string, number> = {};
  const bump = (key: string, by = 1) => {
    counts[key] = (counts[key] ?? 0) + by;
  };

  const dryRun = process.env.SEED_DRY_RUN === "1" || process.env.SEED_DRY_RUN === "true";
  console.log(`\n${dryRun ? "[dry run] " : ""}Seeding "${communityName}" owned by ${owner.displayName}…`);

  // A dry run exercises every insert then rolls the transaction back, persisting nothing.
  class DryRunRollback extends Error {}
  try {
    await db.transaction(async (tx) => {
    // 1. Community + owner membership + system ranks --------------------------
    const [community] = await tx
      .insert(schema.community)
      .values({
        ownerAccountId: owner.id,
        name: communityName,
        shortName: communityName.split(/\s+/).map((w) => w[0]).join("").slice(0, 6).toUpperCase(),
        description: `${communityName} is a serious-roleplay ER:LC community with active police, fire/EMS, and dispatch divisions.`,
        timezone: "America/New_York",
        accessMode: "application",
        warningPointLimit: 5,
        settings: {}
      })
      .returning();
    bump("community");

    const audit = async (input: {
      actorAccountId: string | null;
      area: AuditArea;
      action: AuditActionType;
      objectType: string;
      objectId?: string | null;
      metadata?: Record<string, unknown>;
      createdAt?: Date;
    }) => {
      await tx.insert(schema.auditLogs).values({
        actorAccountId: input.actorAccountId,
        area: input.area,
        action: input.action,
        objectType: input.objectType,
        objectId: input.objectId ?? null,
        metadata: input.metadata ?? {},
        createdAt: input.createdAt ?? new Date()
      });
      bump("auditLogs");
    };

    const memberSlugger = makeSlugger();
    const [ownerMembership] = await tx
      .insert(schema.communityMemberships)
      .values({
        accountId: owner.id,
        slug: memberSlugger(owner.displayName || "owner"),
        status: "active",
        displayName: owner.displayName,
        robloxUserId: owner.userId,
        robloxUsername: owner.robloxUsername,
        joinedAt: daysAgo(180)
      })
      .returning();
    bump("memberships");

    // System ranks, mirroring the API's community-create flow.
    await tx
      .insert(schema.ranks)
      .values({ name: "Everyone", systemKey: "everyone", position: 1000 });
    const [ownerRank] = await tx
      .insert(schema.ranks)
      .values({ name: "Owner", systemKey: "owner", position: 0, isAdmin: true })
      .returning();
    await tx.insert(schema.memberRankAssignments).values({
      rankId: ownerRank.id,
      membershipId: ownerMembership.id,
      assignedByAccountId: owner.id
    });
    bump("ranks", 2);

    await audit({
      actorAccountId: owner.id,
      area: "community",
      action: "community.created",
      objectType: "community",
      objectId: null,
      metadata: { seeded: true },
      createdAt: daysAgo(180)
    });

    // 2. Community staff ranks (department-less) ------------------------------
    const [adminRank] = await tx
      .insert(schema.ranks)
      .values({ name: "Administrator", position: 1, isAdmin: true })
      .returning();
    const [managerRank] = await tx
      .insert(schema.ranks)
      .values({ name: "Community Manager", position: 2, permissions: COMMUNITY_MANAGER_PERMS })
      .returning();
    const [moderatorRank] = await tx
      .insert(schema.ranks)
      .values({ name: "Moderator", position: 3, permissions: MODERATOR_PERMS })
      .returning();
    bump("ranks", 3);
    const staffRanks = [adminRank, managerRank, moderatorRank];

    // 3. Departments + their rank ladders -------------------------------------
    const deptSlugger = makeSlugger();
    interface SeededDept {
      id: string;
      blueprint: DeptBlueprint;
      ranks: { id: string; name: string }[];
      usedCallsigns: Set<string>;
    }
    const departments: SeededDept[] = [];

    for (const blueprint of DEPARTMENTS) {
      const [dept] = await tx
        .insert(schema.departments)
        .values({
          name: blueprint.name,
          shortName: blueprint.shortName,
          color: blueprint.color,
          slug: deptSlugger(blueprint.shortName),
          callsignFormat: blueprint.callsignFormat,
          description: blueprint.description
        })
        .returning();
      bump("departments");
      await audit({
        actorAccountId: owner.id,
        area: "department",
        action: "department.created",
        objectType: "department",
        objectId: dept.id,
        metadata: { name: blueprint.name },
        createdAt: daysAgo(randInt(120, 170))
      });

      const ranks: { id: string; name: string }[] = [];
      for (let level = 0; level < blueprint.ranks.length; level += 1) {
        const [rank] = await tx
          .insert(schema.ranks)
          .values({
            departmentId: dept.id,
            name: blueprint.ranks[level],
            position: level,
            permissions: deptRankPerms(level, blueprint.ranks.length),
            weeklyMinutes: (deptRankHours(level, blueprint.ranks.length) ?? 0) * 60 || null
          })
          .returning();
        if (rank.weeklyMinutes !== null) {
          await tx
            .insert(schema.rankHours)
            .values({ rankId: rank.id, weeklyMinutes: rank.weeklyMinutes, since: daysAgo(180) });
        }
        ranks.push({ id: rank.id, name: rank.name });
        bump("ranks");
      }
      departments.push({ id: dept.id, blueprint, ranks, usedCallsigns: new Set() });
    }

    const callsignFor = (dept: SeededDept) => {
      for (;;) {
        const cs = dept.blueprint.callsignFormat.replace(/N/g, () => String(rand(10)));
        if (!dept.usedCallsigns.has(cs)) {
          dept.usedCallsigns.add(cs);
          return cs;
        }
      }
    };

    // Put the owner in the lead department for flavor.
    const lead = departments[0];
    await tx.insert(schema.memberDepartmentAssignments).values({
      membershipId: ownerMembership.id,
      departmentId: lead.id,
      assignedByAccountId: owner.id,
      callsign: callsignFor(lead)
    });
    await tx.insert(schema.memberRankAssignments).values({
      membershipId: ownerMembership.id,
      rankId: lead.ranks[0].id,
      assignedByAccountId: owner.id
    });

    // 4. Synthetic members ----------------------------------------------------
    interface SeededMember {
      membershipId: string;
      accountId: string;
      status: MemberStatus;
      displayName: string;
      isActive: boolean;
      joinedAt: Date;
      places: { departmentId: string; callsign: string }[];
    }
    const members: SeededMember[] = [];
    const staffAccountIds: string[] = [owner.id];

    for (let i = 0; i < MEMBER_COUNT; i += 1) {
      const first = pick(FIRST_NAMES);
      const last = pick(LAST_NAMES);
      const displayName = `${first} ${last}`;
      const username = `${first}${last}${chance(0.5) ? randInt(1, 99) : ""}`;
      const userId = nextUserId();
      const status = pick(memberStatusPool);
      const isActive = status === "active";
      const joinedAt = daysAgo(randInt(3, 175));

      await tx.insert(schema.user).values({ id: userId, name: displayName });
      const [account] = await tx
        .insert(schema.platformAccounts)
        .values({
          userId,
          displayName,
          robloxUserId: userId,
          robloxUsername: username
        })
        .returning();
      bump("users");

      const removed = status === "removed" || status === "banned";
      const [membership] = await tx
        .insert(schema.communityMemberships)
        .values({
          accountId: account.id,
          slug: memberSlugger(displayName),
          status,
          displayName,
          robloxUserId: userId,
          robloxUsername: username,
          notes: chance(0.3) ? pick(NOTES) : null,
          joinedAt,
          removedAt: removed ? daysAgo(randInt(1, 30)) : null,
          removedByAccountId: removed ? owner.id : null
        })
        .returning();
      bump("memberships");

      const places: SeededMember["places"] = [];
      members.push({ membershipId: membership.id, accountId: account.id, status, displayName, isActive, joinedAt, places });

      await tx.insert(schema.memberHistory).values({
        membershipId: membership.id,
        actorAccountId: owner.id,
        action: "member.joined",
        createdAt: joinedAt
      });
      await audit({
        actorAccountId: owner.id,
        area: "member",
        action: "member.joined",
        objectType: "membership",
        objectId: membership.id,
        metadata: { displayName },
        createdAt: joinedAt
      });

      if (removed) {
        const action = status === "banned" ? "member.banned" : "member.removed";
        await tx.insert(schema.memberHistory).values({
          membershipId: membership.id,
          actorAccountId: owner.id,
          action,
          reason: "Inactivity / conduct",
          createdAt: daysAgo(randInt(1, 20))
        });
      }

      // Active + suspended members get department + rank assignments.
      if (status === "active" || status === "suspended") {
        const joined = sample(departments, chance(0.25) ? 2 : 1);
        for (const dept of joined) {
          // Weight toward the lower half of the ladder.
          const level = Math.min(dept.ranks.length - 1, randInt(2, dept.ranks.length - 1));
          const callsign = callsignFor(dept);
          places.push({ departmentId: dept.id, callsign });
          await tx.insert(schema.memberDepartmentAssignments).values({
            membershipId: membership.id,
            departmentId: dept.id,
            assignedByAccountId: owner.id,
            callsign,
            assignedAt: joinedAt
          });
          await tx.insert(schema.memberRankAssignments).values({
            membershipId: membership.id,
            rankId: dept.ranks[level].id,
            assignedByAccountId: owner.id,
            assignedAt: joinedAt
          });
          bump("departmentAssignments");
        }
      }
    }

    // Promote a few active members to community staff ranks.
    const activeMembers = members.filter((m) => m.isActive);
    for (const member of sample(activeMembers, Math.min(4, activeMembers.length))) {
      const rank = pick(staffRanks);
      await tx.insert(schema.memberRankAssignments).values({
        membershipId: member.membershipId,
        rankId: rank.id,
        assignedByAccountId: owner.id
      });
      staffAccountIds.push(member.accountId);
    }

    // 5. Datasets (penal code, 10-codes, + a custom one) ----------------------
    const datasetSlugger = makeSlugger();
    const datasetIdByKind = new Map<string, string>();
    const penalEntries: { id: string; values: Record<string, unknown> }[] = [];

    for (const builtIn of BUILT_IN_DATASETS) {
      const [dataset] = await tx
        .insert(schema.datasets)
        .values({
          kind: builtIn.kind,
          name: builtIn.name,
          slug: datasetSlugger(builtIn.name),
          description: null
        })
        .returning();
      datasetIdByKind.set(builtIn.kind, dataset.id);
      bump("datasets");

      let position = 0;
      for (const field of builtIn.fields) {
        await tx.insert(schema.recordFieldDefinitions).values({
          recordType: "dataset",
          targetId: dataset.id,
          key: field.key,
          label: field.label,
          type: field.type,
          required: field.required,
          config: field.config,
          position: position++,
          system: true
        });
      }

      const template = builtIn.kind === "penal_code" ? datasetTemplate("penal-code-common") : datasetTemplate("ten-codes-standard");
      for (const entry of template.entries) {
        const [row] = await tx
          .insert(schema.datasetEntries)
          .values({ datasetId: dataset.id, values: entry })
          .returning();
        if (builtIn.kind === "penal_code") penalEntries.push({ id: row.id, values: entry });
        bump("datasetEntries");
      }
      await audit({
        actorAccountId: owner.id,
        area: "dataset",
        action: "dataset.created",
        objectType: "dataset",
        objectId: dataset.id,
        metadata: { name: builtIn.name },
        createdAt: daysAgo(randInt(100, 160))
      });
    }

    const penalDatasetId = datasetIdByKind.get("penal_code")!;

    const [towDataset] = await tx
      .insert(schema.datasets)
      .values({
        kind: "custom",
        name: "Tow Companies",
        slug: datasetSlugger("Tow Companies"),
        description: "Approved towing and impound contractors."
      })
      .returning();
    bump("datasets");
    await tx.insert(schema.recordFieldDefinitions).values([
      { recordType: "dataset", targetId: towDataset.id, key: "name", label: "Company", type: "text", required: true, position: 0 },
      { recordType: "dataset", targetId: towDataset.id, key: "phone", label: "Phone", type: "text", required: false, position: 1 }
    ]);
    for (const company of ["Riverside Towing", "Capitol Recovery", "Harbor Impound"]) {
      await tx.insert(schema.datasetEntries).values({
        datasetId: towDataset.id,
        values: { name: company, phone: `(555) ${randInt(200, 999)}-${String(randInt(0, 9999)).padStart(4, "0")}` }
      });
      bump("datasetEntries");
    }

    // 6. Record-type field schemas (reusing the starter templates) ------------
    for (const key of ["character-standard", "vehicle-standard", "citation-standard", "warrant-standard", "arrest-standard"]) {
      const template = recordTemplate(key);
      await insertFields(
        tx,
        { recordType: template.recordType, targetId: null },
        templateFieldsToSpecs(template.fields),
        penalDatasetId
      );
      bump("recordFields", template.fields.length);
    }

    // 7. License types + their schemas ----------------------------------------
    const licenseSlugger = makeSlugger();
    const licenseTypes: { id: string; templateKey: string }[] = [];
    for (const key of ["license-driver", "license-ccw", "license-hunting", "license-business"]) {
      const template = licenseTemplate(key);
      const [type] = await tx
        .insert(schema.licenseTypes)
        .values({
          name: template.name,
          slug: licenseSlugger(template.name),
          description: template.licenseDescription
        })
        .returning();
      await insertFields(
        tx,
        { recordType: "license_type", targetId: type.id },
        templateFieldsToSpecs(template.fields)
      );
      licenseTypes.push({ id: type.id, templateKey: key });
      bump("licenseTypes");
      await audit({
        actorAccountId: owner.id,
        area: "record",
        action: "license_type.created",
        objectType: "license_type",
        objectId: type.id,
        metadata: { name: template.name },
        createdAt: daysAgo(randInt(90, 150))
      });
    }

    // 8. Characters / vehicles / licenses / civilian records ------------------
    const usedPlates = new Set<string>();
    const allCharacters: { id: string; communityMemberId: string }[] = [];

    for (const member of sample(activeMembers, Math.min(CHARACTER_MEMBERS, activeMembers.length))) {
      const charCount = randInt(1, 2);
      for (let c = 0; c < charCount; c += 1) {
        const charName = `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
        const [character] = await tx
          .insert(schema.characters)
          .values({
            membershipId: member.membershipId,
            displayName: charName,
            values: characterValues(),
            createdByAccountId: member.accountId
          })
          .returning();
        allCharacters.push({ id: character.id, communityMemberId: member.membershipId });
        bump("characters");
        await audit({
          actorAccountId: member.accountId,
          area: "record",
          action: "character.created",
          objectType: "character",
          objectId: character.id,
          metadata: { name: charName },
          createdAt: daysAgo(randInt(1, 120))
        });

        for (let v = 0; v < randInt(1, 2); v += 1) {
          await tx.insert(schema.vehicles).values({
            characterId: character.id,
            plate: plateGen(usedPlates),
            values: vehicleValues(),
            createdByAccountId: member.accountId
          });
          bump("vehicles");
        }

        for (let l = 0; l < randInt(0, 2); l += 1) {
          const type = pick(licenseTypes);
          await tx.insert(schema.licenses).values({
            licenseTypeId: type.id,
            characterId: character.id,
            status: pick(["active", "active", "active", "suspended", "expired"]) as "active" | "suspended" | "expired",
            values: licenseValuesFor(type.templateKey),
            issuedByAccountId: pick(staffAccountIds),
            issuedAt: daysAgo(randInt(10, 200)),
            expiresAt: daysFromNow(randInt(30, 700))
          });
          bump("licenses");
        }
      }
    }

    // Citations / warrants / arrests against random characters.
    const recordSpecs: {
      type: RecordType;
      targetKey: string;
      count: number;
      statuses: (CivilianRecordStatus | null)[];
    }[] = [
      { type: "citation", targetKey: "charge", count: 14, statuses: ["issued", "paid", "voided"] },
      { type: "warrant", targetKey: "charges", count: 6, statuses: ["active", "served", "voided"] },
      { type: "arrest", targetKey: "charges", count: 8, statuses: [null] }
    ];
    for (const spec of recordSpecs) {
      for (let i = 0; i < spec.count && allCharacters.length > 0; i += 1) {
        const character = pick(allCharacters);
        const entry = pick(penalEntries);
        const base: Record<string, unknown> = { offense: entry.id, [spec.targetKey]: entry.values.title };
        if (spec.type === "citation") {
          base.fine = Number(entry.values.fine) || 0;
          base.location = pick(LOCATIONS);
          base.court_date = isoDate(daysFromNow(randInt(7, 60)));
          if (chance(0.4)) base.notes = pick(NOTES);
        } else if (spec.type === "warrant") {
          base.warrant_type = pick(["arrest", "search", "bench"]);
          base.issuing_judge = pick(JUDGES);
          base.expires_on = isoDate(daysFromNow(randInt(14, 120)));
        } else {
          base.location = pick(LOCATIONS);
          base.bail_amount = pick([0, 500, 1000, 2500, 10000]);
          base.narrative = pick(NARRATIVES);
        }

        const [record] = await tx
          .insert(schema.civilianRecords)
          .values({
            recordType: spec.type,
            characterId: character.id,
            status: pick(spec.statuses),
            occurredAt: daysAgo(randInt(1, 150)),
            issuedByAccountId: pick(staffAccountIds),
            values: pruned(base)
          })
          .returning();
        bump(`${spec.type}s`);
        await audit({
          actorAccountId: pick(staffAccountIds),
          area: "record",
          action: "record.created",
          objectType: spec.type,
          objectId: record.id,
          metadata: { recordType: spec.type },
          createdAt: daysAgo(randInt(1, 120))
        });
      }
    }

    // 9. Application forms + responses + review threads -----------------------
    const formSlugger = makeSlugger();
    interface SeededForm {
      id: string;
      fields: FieldRow[];
      kind: "community" | "department";
    }

    const joinFormSpecs: FieldSpec[] = [
      { label: "Roblox username", type: "text", required: true },
      { label: "Age", type: "number", required: true },
      { label: "Timezone", type: "text" },
      { label: "Why do you want to join?", type: "text", required: true, config: { multiline: true } },
      { label: "Prior roleplay experience", type: "text", config: { multiline: true } },
      { label: "How did you hear about us?", type: "select", config: { options: [{ value: "discord", label: "Discord" }, { value: "friend", label: "A friend" }, { value: "ingame", label: "In-game" }], multiple: false } }
    ];
    const deptFormSpecs: FieldSpec[] = [
      { label: "Why this department?", type: "text", required: true, config: { multiline: true } },
      { label: "Relevant experience", type: "text", config: { multiline: true } },
      { label: "Availability (hours per week)", type: "number" }
    ];

    const [joinForm] = await tx
      .insert(schema.applicationForms)
      .values({
        kind: "community",
        title: `${community.shortName ?? "Community"} Membership Application`,
        slug: formSlugger("membership-application"),
        description: "Apply to join the community. Tell us a bit about yourself and your roleplay style.",
        status: "open"
      })
      .returning();
    const joinFields = await insertFields(
      tx,
      { recordType: "application_form", targetId: joinForm.id },
      joinFormSpecs
    );
    bump("applicationForms");
    await audit({
      actorAccountId: owner.id,
      area: "application",
      action: "application.form_created",
      objectType: "application_form",
      objectId: joinForm.id,
      createdAt: daysAgo(160)
    });

    const seededForms: SeededForm[] = [{ id: joinForm.id, fields: joinFields, kind: "community" }];

    for (const dept of departments.slice(0, 2)) {
      const [deptForm] = await tx
        .insert(schema.applicationForms)
        .values({
          kind: "department",
          title: `${dept.blueprint.shortName} Recruitment`,
          slug: formSlugger(`${dept.blueprint.shortName}-recruitment`),
          description: `Apply to join ${dept.blueprint.name}.`,
          targetDepartmentId: dept.id,
          status: "open"
        })
        .returning();
      const fields = await insertFields(
        tx,
        { recordType: "application_form", targetId: deptForm.id },
        deptFormSpecs
      );
      bump("applicationForms");
      seededForms.push({ id: deptForm.id, fields, kind: "department" });
    }

    // Applicant pool: some applicant-only accounts plus a few existing members.
    const applicantAccounts: string[] = [];
    for (let i = 0; i < APPLICANT_ONLY_COUNT; i += 1) {
      const displayName = `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
      const userId = nextUserId();
      await tx.insert(schema.user).values({ id: userId, name: displayName });
      const [account] = await tx
        .insert(schema.platformAccounts)
        .values({ userId, displayName, robloxUserId: userId, robloxUsername: displayName.replace(/\s+/g, "") })
        .returning();
      applicantAccounts.push(account.id);
      bump("users");
    }
    applicantAccounts.push(...sample(activeMembers, Math.min(6, activeMembers.length)).map((m) => m.accountId));

    const responseStatuses = ["submitted", "under_review", "interview", "accepted", "denied", "withdrawn"] as const;
    for (const form of seededForms) {
      const applicants = sample(applicantAccounts, Math.min(applicantAccounts.length, randInt(4, 7)));
      for (const applicantAccountId of applicants) {
        const status = pick(responseStatuses);
        const submittedAt = daysAgo(randInt(1, 90));
        const values = pruned(
          Object.fromEntries(
            form.fields
              .filter((f) => f.required || chance(0.7))
              .map((f) => [f.key, randomFieldValue({ type: f.type, config: f.config })])
          )
        );
        const terminal = status === "accepted" || status === "denied" || status === "withdrawn";

        const [response] = await tx
          .insert(schema.applicationResponses)
          .values({
            formId: form.id,
            applicantAccountId,
            status,
            values,
            submittedAt,
            decidedByAccountId: terminal && status !== "withdrawn" ? owner.id : null,
            decidedAt: terminal ? daysAgo(randInt(0, 30)) : null,
            resultMembershipId:
              status === "accepted" && activeMembers.length ? pick(activeMembers).membershipId : null
          })
          .returning();
        bump("applicationResponses");

        await tx.insert(schema.applicationResponseEvents).values({
          responseId: response.id,
          actorAccountId: owner.id,
          type: "note",
          body: "Application received and queued for review.",
          createdAt: submittedAt
        });
        if (terminal && status !== "withdrawn") {
          await tx.insert(schema.applicationResponseEvents).values({
            responseId: response.id,
            actorAccountId: owner.id,
            type: "decision",
            body: status === "accepted" ? "Welcome aboard!" : "Not a fit at this time.",
            createdAt: daysAgo(randInt(0, 25))
          });
        }
        await audit({
          actorAccountId: applicantAccountId,
          area: "application",
          action: "application.submitted",
          objectType: "application_response",
          objectId: response.id,
          createdAt: submittedAt
        });
      }
    }

    // 10. Documents (+ versions) and announcements ----------------------------
    const docSlugger = makeSlugger();
    const docs: { title: string; summary: string; body: string; status: "draft" | "published"; visibility: "members" | "department" | "rank" | "staff"; deptIndex?: number }[] = [
      { title: "Standard Operating Procedures", summary: "Baseline SOPs for all sworn personnel.", body: "## Standard Operating Procedures\n\nAll personnel are expected to maintain professionalism on and off duty.\n\n1. Maintain radio discipline at all times.\n2. Use plain language for emergencies.\n3. Document every stop and interaction.", status: "published", visibility: "members" },
      { title: "Code of Conduct", summary: "Community-wide expectations.", body: "# Code of Conduct\n\nTreat everyone with respect. Toxicity, harassment, and OOC drama are not tolerated.", status: "published", visibility: "members" },
      { title: "Use of Force Policy", summary: "When and how force may be applied.", body: "## Use of Force\n\nForce must be objectively reasonable and proportional to the threat. De-escalate whenever possible.", status: "published", visibility: "department", deptIndex: 0 },
      { title: "Pursuit Policy (Draft)", summary: "Work-in-progress pursuit guidelines.", body: "## Pursuit Policy\n\n_Draft — pending command review._\n\nPursuits require supervisor authorization and continuous risk assessment.", status: "draft", visibility: "staff" },
      { title: "Command Staff Handbook", summary: "Internal handbook for command ranks.", body: "## Command Staff Handbook\n\nThis document covers promotions, discipline, and roster management.", status: "published", visibility: "staff" }
    ];
    for (const doc of docs) {
      const [document] = await tx
        .insert(schema.documents)
        .values({
          title: doc.title,
          slug: docSlugger(doc.title),
          summary: doc.summary,
          body: doc.body,
          status: doc.status,
          visibility: doc.visibility,
          departmentId: doc.visibility === "department" && doc.deptIndex !== undefined ? departments[doc.deptIndex].id : null,
          currentVersion: 1,
          createdByAccountId: owner.id,
          updatedByAccountId: owner.id
        })
        .returning();
      bump("documents");
      if (doc.status === "published") {
        await tx.insert(schema.documentVersions).values({
          documentId: document.id,
          version: 1,
          title: doc.title,
          summary: doc.summary,
          body: doc.body,
          editedByAccountId: owner.id,
          createdAt: daysAgo(randInt(20, 120))
        });
      }
      await audit({
        actorAccountId: owner.id,
        area: "document",
        action: "document.created",
        objectType: "document",
        objectId: document.id,
        metadata: { title: doc.title },
        createdAt: daysAgo(randInt(10, 120))
      });
    }

    const annSlugger = makeSlugger();
    const anns: { title: string; summary: string; body: string; status: "draft" | "published"; pinned: boolean }[] = [
      { title: "Weekly Patrol Night — Friday 8PM ET", summary: "Join us for the weekly all-hands patrol.", body: "Our weekly patrol night is this **Friday at 8PM ET**. All units encouraged to attend. Dispatch will be staffed.", status: "published", pinned: true },
      { title: "New Application Cycle Open", summary: "Membership applications are now open.", body: "We're accepting new members! Share the application link with friends who want serious RP.", status: "published", pinned: false },
      { title: "Server Maintenance Notice", summary: "Brief downtime expected this weekend.", body: "The CAD will be briefly unavailable Saturday morning for maintenance.", status: "published", pinned: false },
      { title: "Holiday Event (Draft)", summary: "Planning a county-wide holiday event.", body: "_Draft._ Details for the upcoming holiday event are being finalized.", status: "draft", pinned: false }
    ];
    for (const ann of anns) {
      const [announcement] = await tx
        .insert(schema.announcements)
        .values({
          title: ann.title,
          slug: annSlugger(ann.title),
          summary: ann.summary,
          body: ann.body,
          status: ann.status,
          pinned: ann.pinned,
          visibility: "members",
          publishedAt: ann.status === "published" ? daysAgo(randInt(1, 40)) : null,
          createdByAccountId: owner.id,
          updatedByAccountId: owner.id
        })
        .returning();
      bump("announcements");
      await audit({
        actorAccountId: owner.id,
        area: "announcement",
        action: "announcement.created",
        objectType: "announcement",
        objectId: announcement.id,
        metadata: { title: ann.title },
        createdAt: daysAgo(randInt(1, 40))
      });
    }

    // Warnings: one that counts, one that's appealed, one that ran out, and one withdrawn ------
    const day = 24 * 60 * 60 * 1000;
    const warned = sample(activeMembers, 3);
    const given: (Omit<typeof schema.warnings.$inferInsert, "membershipId"> & { to: number })[] = [
      { to: 0, points: 3, reason: "Rammed another unit during a pursuit on Main St.", createdAt: daysAgo(6) },
      {
        to: 0,
        points: 2,
        reason: "Talked over dispatch on the main channel all evening.",
        createdAt: daysAgo(2),
        appeal: "My push-to-talk key was stuck. I've changed it since.",
        appealedAt: daysAgo(1)
      },
      { to: 1, points: 1, reason: "Went on duty and left the game running.", createdAt: daysAgo(45) },
      {
        to: 2,
        points: 2,
        reason: "Pulled someone over without a reason.",
        createdAt: daysAgo(12),
        withdrawnAt: daysAgo(10),
        withdrawnByAccountId: owner.id
      }
    ];
    for (const { to, ...warning } of given) {
      const member = warned[to];
      if (!member) continue;
      const [row] = await tx
        .insert(schema.warnings)
        .values({
          ...warning,
          membershipId: member.membershipId,
          issuedByAccountId: owner.id,
          expiresAt: new Date(warning.createdAt!.getTime() + 30 * day)
        })
        .returning();
      bump("warnings");
      await audit({
        actorAccountId: owner.id,
        area: "member",
        action: "warning.issued",
        objectType: "community_membership",
        objectId: member.membershipId,
        metadata: { warningId: row.id, points: row.points },
        createdAt: row.createdAt
      });
    }

    // Time on duty over the last weeks, at most one evening session a day ------------------------
    for (const { membershipId, joinedAt, places } of activeMembers) {
      if (places.length === 0) continue;
      const keenness = 0.2 + Math.random() * 0.4;
      for (let ago = 1; ago <= 42; ago += 1) {
        const onDutyAt = daysAgo(ago);
        onDutyAt.setUTCHours(0, randInt(0, 120), 0, 0);
        if (onDutyAt < joinedAt || !chance(keenness)) continue;
        const offDutyAt = new Date(onDutyAt.getTime() + randInt(35, 130) * 60_000);
        await tx.insert(schema.cadUnits).values({ membershipId, ...pick(places), onDutyAt, offDutyAt });
        bump("dutySessions");
      }
    }

    // Leave: one away now, one back again, and two waiting for an answer --------------------------
    // Whoever joined first gets the leave that's in the past.
    const away = sample(activeMembers, 4).sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());
    const leave: Omit<typeof schema.leaveRequests.$inferInsert, "membershipId">[] = [
      { startsOn: isoDate(daysAgo(20)), endsOn: isoDate(daysAgo(15)), reason: "Moving house.", status: "approved" },
      { startsOn: isoDate(daysAgo(3)), endsOn: isoDate(daysFromNow(8)), reason: "With family, no PC there.", status: "approved" },
      { startsOn: isoDate(daysFromNow(2)), endsOn: isoDate(daysFromNow(9)), reason: "Exams at school." },
      { startsOn: isoDate(daysFromNow(5)), endsOn: isoDate(daysFromNow(6)), reason: "Away for the weekend." }
    ];
    for (const [index, request] of leave.entries()) {
      const member = away[index];
      if (!member) continue;
      const approved = request.status === "approved";
      await tx.insert(schema.leaveRequests).values({
        ...request,
        membershipId: member.membershipId,
        decidedByAccountId: approved ? owner.id : null,
        decidedAt: approved ? daysAgo(21) : null,
        createdAt: approved ? daysAgo(22) : daysAgo(1)
      });
      bump("leave");
    }

      if (dryRun) throw new DryRunRollback();
    });
  } catch (error) {
    if (!(error instanceof DryRunRollback)) throw error;
  }

  // --- summary -------------------------------------------------------------
  const cmsUrl = publicUrl("cms");
  if (dryRun) {
    console.log("\n✓ Dry run complete — transaction rolled back, nothing persisted.\n");
  } else {
    console.log("\n✓ Seed complete.\n");
    console.log(`  Community : ${communityName}`);
    console.log(`  URL       : ${cmsUrl}`);
    console.log(`  Owner     : ${owner.displayName} (@${owner.robloxUsername ?? "?"})`);
  }
  console.log(`\n  ${dryRun ? "Would create" : "Created"}:`);
  const labels: [string, string][] = [
    ["community", "community"],
    ["memberships", "members"],
    ["users", "synthetic users"],
    ["departments", "departments"],
    ["ranks", "ranks"],
    ["departmentAssignments", "department assignments"],
    ["datasets", "datasets"],
    ["datasetEntries", "dataset entries"],
    ["recordFields", "record-schema fields"],
    ["licenseTypes", "license types"],
    ["characters", "characters"],
    ["vehicles", "vehicles"],
    ["licenses", "issued licenses"],
    ["citations", "citations"],
    ["warrants", "warrants"],
    ["arrests", "arrests"],
    ["applicationForms", "application forms"],
    ["applicationResponses", "application responses"],
    ["documents", "documents"],
    ["announcements", "announcements"],
    ["warnings", "warnings"],
    ["dutySessions", "duty sessions"],
    ["leave", "leave requests"],
    ["auditLogs", "audit log entries"]
  ];
  for (const [key, label] of labels) {
    if (counts[key]) console.log(`    ${String(counts[key]).padStart(4)}  ${label}`);
  }
  if (!dryRun) {
    console.log("\n  Tip: dev-login as any synthetic member by their printed id to view the community as them.\n");
  }
}

main()
  .then(() => pool.end())
  .catch(async (error) => {
    console.error("\n✗ Seed failed:", error);
    await pool.end().catch(() => {});
    process.exit(1);
  });
