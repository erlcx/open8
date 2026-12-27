import { eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@open8/db";

type AuditRow = Pick<typeof schema.auditLogs.$inferSelect, "objectType" | "objectId" | "metadata">;
type Lookup = (ids: string[]) => Promise<{ id: string; name: string | null }[]>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const memberName = sql<string>`coalesce(${schema.communityMemberships.displayName}, ${schema.communityMemberships.robloxUsername}, ${schema.platformAccounts.displayName})`;

const members: Lookup = (ids) =>
  db
    .select({ id: schema.communityMemberships.id, name: memberName })
    .from(schema.communityMemberships)
    .innerJoin(
      schema.platformAccounts,
      eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
    )
    .where(inArray(schema.communityMemberships.id, ids));

const characters: Lookup = (ids) =>
  db
    .select({ id: schema.characters.id, name: schema.characters.displayName })
    .from(schema.characters)
    .where(inArray(schema.characters.id, ids));

/** Records and licenses go by the character they're about. */
const records: Lookup = (ids) =>
  db
    .select({ id: schema.civilianRecords.id, name: schema.characters.displayName })
    .from(schema.civilianRecords)
    .innerJoin(schema.characters, eq(schema.civilianRecords.characterId, schema.characters.id))
    .where(inArray(schema.civilianRecords.id, ids));

const licenses: Lookup = (ids) =>
  db
    .select({ id: schema.licenses.id, name: schema.characters.displayName })
    .from(schema.licenses)
    .innerJoin(schema.characters, eq(schema.licenses.characterId, schema.characters.id))
    .where(inArray(schema.licenses.id, ids));

/** Applications go by the person who sent them. */
const applications: Lookup = (ids) =>
  db
    .select({ id: schema.applicationResponses.id, name: schema.platformAccounts.displayName })
    .from(schema.applicationResponses)
    .innerJoin(
      schema.platformAccounts,
      eq(schema.applicationResponses.applicantAccountId, schema.platformAccounts.id)
    )
    .where(inArray(schema.applicationResponses.id, ids));

const departments: Lookup = (ids) =>
  db
    .select({ id: schema.departments.id, name: schema.departments.name })
    .from(schema.departments)
    .where(inArray(schema.departments.id, ids));

const ranks: Lookup = (ids) =>
  db
    .select({ id: schema.ranks.id, name: schema.ranks.name })
    .from(schema.ranks)
    .where(inArray(schema.ranks.id, ids));

const datasets: Lookup = (ids) =>
  db
    .select({ id: schema.datasets.id, name: schema.datasets.name })
    .from(schema.datasets)
    .where(inArray(schema.datasets.id, ids));

const licenseTypes: Lookup = (ids) =>
  db
    .select({ id: schema.licenseTypes.id, name: schema.licenseTypes.name })
    .from(schema.licenseTypes)
    .where(inArray(schema.licenseTypes.id, ids));

const vehicles: Lookup = (ids) =>
  db
    .select({ id: schema.vehicles.id, name: schema.vehicles.plate })
    .from(schema.vehicles)
    .where(inArray(schema.vehicles.id, ids));

const forms: Lookup = (ids) =>
  db
    .select({ id: schema.applicationForms.id, name: schema.applicationForms.title })
    .from(schema.applicationForms)
    .where(inArray(schema.applicationForms.id, ids));

const documents: Lookup = (ids) =>
  db
    .select({ id: schema.documents.id, name: schema.documents.title })
    .from(schema.documents)
    .where(inArray(schema.documents.id, ids));

const announcements: Lookup = (ids) =>
  db
    .select({ id: schema.announcements.id, name: schema.announcements.title })
    .from(schema.announcements)
    .where(inArray(schema.announcements.id, ids));

const channels: Lookup = (ids) =>
  db
    .select({ id: schema.radioChannels.id, name: schema.radioChannels.name })
    .from(schema.radioChannels)
    .where(inArray(schema.radioChannels.id, ids));

const calls: Lookup = (ids) =>
  db
    .select({ id: schema.cadCalls.id, name: sql<string>`'call #' || ${schema.cadCalls.callNumber}` })
    .from(schema.cadCalls)
    .where(inArray(schema.cadCalls.id, ids));

const units: Lookup = (ids) =>
  db
    .select({ id: schema.cadUnits.id, name: schema.cadUnits.callsign })
    .from(schema.cadUnits)
    .where(inArray(schema.cadUnits.id, ids));

const bolos: Lookup = (ids) =>
  db
    .select({ id: schema.cadBolos.id, name: schema.cadBolos.title })
    .from(schema.cadBolos)
    .where(inArray(schema.cadBolos.id, ids));

const incidents: Lookup = (ids) =>
  db
    .select({
      id: schema.cadIncidentReports.id,
      name: sql<string>`'incident #' || ${schema.cadIncidentReports.incidentNumber}`
    })
    .from(schema.cadIncidentReports)
    .where(inArray(schema.cadIncidentReports.id, ids));

const byObjectType: Record<string, Lookup> = {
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
const byMetadataKey: Record<string, Lookup> = {
  membershipId: members,
  characterId: characters,
  datasetId: datasets,
  licenseTypeId: licenseTypes,
  vehicleId: vehicles,
  formId: forms,
  unitId: units,
  fromChannelId: channels,
  toChannelId: channels
};

/**
 * What the things in these entries are called today, by id. Things that were deleted since
 * are missing; the entry that deleted them still holds their name.
 */
export async function auditNames(rows: AuditRow[]): Promise<Record<string, string>> {
  const wanted = new Map<Lookup, Set<string>>();
  const want = (lookup: Lookup | undefined, id: unknown) => {
    if (!lookup || typeof id !== "string" || !UUID.test(id)) return;
    wanted.set(lookup, (wanted.get(lookup) ?? new Set()).add(id));
  };

  for (const { objectType, objectId, metadata } of rows) {
    want(byObjectType[objectType], objectId);
    const next = metadata.next as Record<string, unknown> | undefined;
    for (const [key, lookup] of Object.entries(byMetadataKey)) {
      want(lookup, metadata[key] ?? next?.[key]);
    }
  }

  const found = await Promise.all([...wanted].map(([lookup, ids]) => lookup([...ids])));
  return Object.fromEntries(found.flat().flatMap(({ id, name }) => (name ? [[id, name]] : [])));
}
