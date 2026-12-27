import { eq, ilike, inArray, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { db, schema } from "@open8/db";

type AuditRow = Pick<typeof schema.auditLogs.$inferSelect, "objectType" | "objectId" | "metadata">;

/** The CMS page that shows something. */
export interface AuditPage {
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
}

export interface AuditName {
  name: string;
  /** Missing when it has no page, or was deleted. */
  page?: AuditPage;
}

interface Found {
  id: string;
  name: string | null;
  page?: AuditPage | null;
}

/** One kind of thing entries are about. */
interface Kind {
  id: PgColumn;
  /** What searching for it matches. */
  words: SQLWrapper;
  find: (where: SQL) => Promise<Found[]>;
}

/** Plenty for a page of entries. Only a search for a letter or two gets here. */
const MAX_FOUND = 500;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const memberName = sql<string>`coalesce(${schema.communityMemberships.displayName}, ${schema.communityMemberships.robloxUsername}, ${schema.platformAccounts.displayName})`;

/** Things that are a row of their own, with their name on it. */
function rows(
  table: PgTable & { id: PgColumn; archivedAt?: PgColumn },
  name: PgColumn | SQL<string>,
  page?: AuditPage["type"],
  words: SQLWrapper = name
): Kind {
  return {
    id: table.id,
    words,
    find: async (where) => {
      const found = await db
        .select({
          id: sql<string>`${table.id}`,
          name: sql<string | null>`${name}`,
          gone: table.archivedAt ? sql<boolean>`${table.archivedAt} is not null` : sql<boolean>`false`
        })
        .from(table as PgTable)
        .where(where)
        .limit(MAX_FOUND);
      return found.map(({ id, name, gone }) => ({
        id,
        name,
        page: page && !gone ? { type: page, id } : null
      }));
    }
  };
}

const members: Kind = {
  id: schema.communityMemberships.id,
  words: sql`concat_ws(' ', ${memberName}, ${schema.communityMemberships.robloxUsername})`,
  find: async (where) => {
    const found = await db
      .select({ id: schema.communityMemberships.id, name: memberName })
      .from(schema.communityMemberships)
      .innerJoin(
        schema.platformAccounts,
        eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
      )
      .where(where)
      .limit(MAX_FOUND);
    return found.map(({ id, name }) => ({ id, name, page: { type: "member", id } }));
  }
};

/** Records, licenses and vehicles are on the page of the character they belong to. */
function ofCharacter(
  table: typeof schema.civilianRecords | typeof schema.licenses | typeof schema.vehicles,
  name: PgColumn = schema.characters.displayName
): Kind {
  return {
    id: table.id,
    words: name,
    find: async (where) => {
      const found = await db
        .select({
          id: sql<string>`${table.id}`,
          name: sql<string | null>`${name}`,
          characterId: schema.characters.id,
          gone: sql<boolean>`${schema.characters.archivedAt} is not null`
        })
        .from(table)
        .innerJoin(schema.characters, eq(table.characterId, schema.characters.id))
        .where(where)
        .limit(MAX_FOUND);
      return found.map(({ id, name, characterId, gone }) => ({
        id,
        name,
        page: gone ? null : { type: "character", id: characterId }
      }));
    }
  };
}

/** Applications go by the person who sent them. */
const applications: Kind = {
  id: schema.applicationResponses.id,
  words: schema.platformAccounts.displayName,
  find: async (where) => {
    const found = await db
      .select({
        id: schema.applicationResponses.id,
        name: schema.platformAccounts.displayName,
        formId: schema.applicationResponses.formId
      })
      .from(schema.applicationResponses)
      .innerJoin(
        schema.platformAccounts,
        eq(schema.applicationResponses.applicantAccountId, schema.platformAccounts.id)
      )
      .where(where)
      .limit(MAX_FOUND);
    return found.map(({ id, name, formId }) => ({
      id,
      name,
      page: { type: "application", id, formId }
    }));
  }
};

const characters = rows(schema.characters, schema.characters.displayName, "character");
const records = ofCharacter(schema.civilianRecords);
const licenses = ofCharacter(schema.licenses);
const vehicles = ofCharacter(schema.vehicles, schema.vehicles.plate);
const departments = rows(
  schema.departments,
  schema.departments.name,
  "department",
  sql`concat_ws(' ', ${schema.departments.name}, ${schema.departments.shortName})`
);
const ranks = rows(schema.ranks, schema.ranks.name);
const datasets = rows(schema.datasets, schema.datasets.name, "list");
const licenseTypes = rows(schema.licenseTypes, schema.licenseTypes.name, "license");
const forms = rows(schema.applicationForms, schema.applicationForms.title, "form");
const documents = rows(schema.documents, schema.documents.title, "document");
const announcements = rows(schema.announcements, schema.announcements.title, "announcement");
const channels = rows(schema.radioChannels, schema.radioChannels.name);
const calls = rows(schema.cadCalls, sql<string>`'call #' || ${schema.cadCalls.callNumber}`);
const units = rows(schema.cadUnits, schema.cadUnits.callsign);
const bolos = rows(schema.cadBolos, schema.cadBolos.title);
const incidents = rows(
  schema.cadIncidentReports,
  sql<string>`'incident #' || ${schema.cadIncidentReports.incidentNumber}`
);

const byObjectType: Record<string, Kind> = {
  community_membership: members,
  membership: members,
  radio_member: members,
  character: characters,
  citation: records,
  arrest: records,
  warrant: records,
  license: licenses,
  application_response: applications,
  application_form: forms,
  department: departments,
  rank: ranks,
  dataset: datasets,
  license_type: licenseTypes,
  vehicle: vehicles,
  document: documents,
  announcement: announcements,
  radio_channel: channels,
  cad_call: calls,
  cad_unit: units,
  cad_bolo: bolos,
  cad_incident_report: incidents
};

/** The ids an entry's metadata points at. */
const byMetadataKey: Record<string, Kind> = {
  membershipId: members,
  departmentId: departments,
  rankId: ranks,
  characterId: characters,
  datasetId: datasets,
  licenseTypeId: licenseTypes,
  vehicleId: vehicles,
  formId: forms,
  unitId: units,
  fromChannelId: channels,
  toChannelId: channels
};

const { metadata, objectId, actorAccountId, action } = schema.auditLogs;
/** Every place an entry can hold the id of what it's about. */
const mentions = [sql`${objectId}`, ...Object.keys(byMetadataKey).map((key) => sql`${metadata}->>${key}`)];

/** Entries about something, and those that mention it, like giving a member a rank. */
export function isAbout(id: string): SQL | undefined {
  return UUID.test(id) ? or(...mentions.map((at) => eq(at, id))) : eq(objectId, id);
}

/**
 * Entries that name `text`: whoever did it, whatever it's about, or what it was called then.
 * `actions` are the ones that `text` describes, like "banned".
 */
export async function matchesSearch(
  text: string,
  actions: (typeof action.enumValues)[number][]
): Promise<SQL | undefined> {
  const like = `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  const kinds = [...new Set(Object.values(byObjectType))];
  const found = await Promise.all(kinds.map(({ words, find }) => find(ilike(words as PgColumn, like))));
  const ids = found.flat().map(({ id }) => id);

  return or(
    inArray(
      actorAccountId,
      db
        .select({ id: schema.platformAccounts.id })
        .from(schema.platformAccounts)
        .where(
          or(
            ilike(schema.platformAccounts.displayName, like),
            ilike(schema.platformAccounts.robloxUsername, like)
          )
        )
    ),
    ...(ids.length > 0 ? mentions.map((at) => inArray(at, ids)) : []),
    // Deleted things and people who haven't joined yet only have a name here.
    ...["name", "title", "displayName", "command"].map((key) => ilike(sql`${metadata}->>${key}`, like)),
    actions.length > 0 ? inArray(action, actions) : undefined
  );
}

/**
 * What the things in these entries are called today, by id. Things that were erased since are
 * missing; the entry that erased them still holds their name. `aboutId` is named as well,
 * whether or not anything happened to it.
 */
export async function auditNames(
  entries: AuditRow[],
  aboutId?: string
): Promise<Record<string, AuditName>> {
  const wanted = new Map<Kind, Set<string>>();
  const want = (kind: Kind | undefined, id: unknown) => {
    if (!kind || typeof id !== "string" || !UUID.test(id)) return;
    wanted.set(kind, (wanted.get(kind) ?? new Set()).add(id));
  };

  for (const { objectType, objectId, metadata } of entries) {
    want(byObjectType[objectType], objectId);
    const next = metadata.next as Record<string, unknown> | undefined;
    for (const [key, kind] of Object.entries(byMetadataKey)) {
      want(kind, metadata[key] ?? next?.[key]);
    }
  }
  if (aboutId) for (const kind of Object.values(byObjectType)) want(kind, aboutId);

  const names: Record<string, AuditName> = {};
  const add = (found: Found[]) => {
    for (const { id, name, page } of found) {
      if (name) names[id] = { name, ...(page ? { page } : {}) };
    }
    return found;
  };
  const load = (kind: Kind, ids: string[]) => kind.find(inArray(kind.id, ids)).then(add);

  const found = await Promise.all([...wanted].map(([kind, ids]) => load(kind, [...ids])));
  // An application says who sent it. What they applied to is on its form.
  const formIds = found.flat().flatMap(({ page }) => page?.formId ?? []);
  if (formIds.length > 0) await load(forms, formIds);
  return names;
}
