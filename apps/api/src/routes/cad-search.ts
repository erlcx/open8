import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, exists, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { cadCapabilities, type CadCapabilities } from "@open8/permissions";

import { getCommunityAccess } from "../lib/access";
import { requireCadModule } from "../lib/cad-access";
import { loadCadModules } from "../lib/cad-settings";
import { requireRequestContext } from "../lib/context";
import { forbidden } from "../lib/errors";
import { optionalQueryString } from "../lib/parse";
import { activeBoloFilter } from "./cad-bolos";

/**
 * The MDT unified search: one query across characters,
 * vehicles, and law-enforcement records plus CAD BOLOs. Each result group is only
 * queried — and only returned — when the member holds the matching capability, so
 * visibility is enforced per result type (the same `cad.*` gate the surfaces use).
 * Live in-game players/vehicles are matched in the frontend against the single SSE
 * subscription as a complementary group, never here — authoritative DB only.
 */

const GROUP_LIMIT = 12;

export async function registerCadSearchRoutes(app: FastifyInstance) {
  app.get(
    "/v1/cad/search",
    async (request: FastifyRequest<{ Querystring: { q?: string } }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const c = cadCapabilities(access.subject);
      requireSearchAccess(c);
      await requireCadModule("mdt");
      const modules = await loadCadModules();
      const seesBolos = modules.bolos && canReadBolos(c);

      const query = optionalQueryString(request.query.q, "q", 120);
      if (!query) {
        return emptyResults();
      }

      const like = `%${query}%`;
      const plateLike = `%${query.trim().toUpperCase()}%`;

      const [characters, vehicles, citations, warrants, arrests, bolos] = await Promise.all([
        modules.civilians && canReadCivilians(c) ? searchCharacters(like, seesBolos) : [],
        modules.vehicles && canReadVehicles(c)
          ? searchVehicles(like, plateLike, seesBolos)
          : [],
        modules.citations && canReadRecordType(c, "citation") ? searchRecords("citation", like) : [],
        modules.warrants && canReadRecordType(c, "warrant") ? searchRecords("warrant", like) : [],
        modules.arrests && canReadRecordType(c, "arrest") ? searchRecords("arrest", like) : [],
        seesBolos ? searchBolos(like, plateLike) : []
      ]);

      return { query, characters, vehicles, citations, warrants, arrests, bolos };
    }
  );
}

// --- capability gates ---------------------------------------------------------

const canReadCivilians = (c: CadCapabilities) => c.canManageCivilians || c.canReadRecords;
const canReadVehicles = (c: CadCapabilities) => c.canManageVehicles || c.canReadRecords;
const canReadBolos = (c: CadCapabilities) => c.canManageBolos || c.canReadRecords;
const canReadRecordType = (c: CadCapabilities, recordType: "citation" | "warrant" | "arrest") =>
  c.canReadRecords ||
  (recordType === "citation"
    ? c.canManageCitations
    : recordType === "warrant"
      ? c.canManageWarrants
      : c.canManageArrests);

/** Reachable when the member can read at least one result group. */
function requireSearchAccess(c: CadCapabilities) {
  if (
    !canReadCivilians(c) &&
    !canReadVehicles(c) &&
    !canReadBolos(c) &&
    !canReadRecordType(c, "citation") &&
    !canReadRecordType(c, "warrant") &&
    !canReadRecordType(c, "arrest")
  ) {
    throw forbidden();
  }
}

function emptyResults() {
  return { query: "", characters: [], vehicles: [], citations: [], warrants: [], arrests: [], bolos: [] };
}

// --- group queries ------------------------------------------------------------

/** Whether an active BOLO is out on the subject, so those rows can be marked and come first. */
function hasActiveBolo(subject: SQL | undefined) {
  const bolo = db
    .select({ id: schema.cadBolos.id })
    .from(schema.cadBolos)
    .where(and(activeBoloFilter(), subject));
  return sql<boolean>`${exists(bolo)}`;
}

async function searchCharacters(like: string, seesBolos: boolean) {
  const ownVehicles = db
    .select({ id: schema.vehicles.id })
    .from(schema.vehicles)
    .where(
      and(eq(schema.vehicles.characterId, schema.characters.id), isNull(schema.vehicles.archivedAt))
    );
  const hasBolo = seesBolos
    ? hasActiveBolo(
        or(
          eq(schema.cadBolos.characterId, schema.characters.id),
          inArray(schema.cadBolos.vehicleId, ownVehicles)
        )
      )
    : sql<boolean>`false`;
  const rows = await db
    .select({
      id: schema.characters.id,
      displayName: schema.characters.displayName,
      idPhotoUrl: schema.characters.idPhotoUrl,
      ownerName: schema.platformAccounts.displayName,
      ownerRobloxUserId: schema.platformAccounts.robloxUserId,
      hasBolo
    })
    .from(schema.characters)
    .innerJoin(
      schema.communityMemberships,
      eq(schema.characters.membershipId, schema.communityMemberships.id)
    )
    .innerJoin(
      schema.platformAccounts,
      eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
    )
    .where(and(isNull(schema.characters.archivedAt), ilike(schema.characters.displayName, like)))
    .orderBy(desc(hasBolo), desc(schema.characters.createdAt))
    .limit(GROUP_LIMIT);
  return rows;
}

async function searchVehicles(like: string, plateLike: string, seesBolos: boolean) {
  const hasBolo = seesBolos
    ? hasActiveBolo(
        or(
          eq(schema.cadBolos.characterId, schema.characters.id),
          eq(schema.cadBolos.vehicleId, schema.vehicles.id)
        )
      )
    : sql<boolean>`false`;
  const rows = await db
    .select({
      id: schema.vehicles.id,
      plate: schema.vehicles.plate,
      characterId: schema.characters.id,
      characterName: schema.characters.displayName,
      hasBolo
    })
    .from(schema.vehicles)
    .innerJoin(schema.characters, eq(schema.vehicles.characterId, schema.characters.id))
    .where(
      and(
        isNull(schema.vehicles.archivedAt),
        or(ilike(schema.vehicles.plate, plateLike), ilike(schema.characters.displayName, like))
      )
    )
    .orderBy(desc(hasBolo), desc(schema.vehicles.createdAt))
    .limit(GROUP_LIMIT);
  return rows;
}

async function searchRecords(recordType: "citation" | "warrant" | "arrest", like: string) {
  const rows = await db
    .select({
      id: schema.civilianRecords.id,
      recordType: schema.civilianRecords.recordType,
      status: schema.civilianRecords.status,
      occurredAt: schema.civilianRecords.occurredAt,
      characterId: schema.characters.id,
      characterName: schema.characters.displayName
    })
    .from(schema.civilianRecords)
    .innerJoin(schema.characters, eq(schema.civilianRecords.characterId, schema.characters.id))
    .where(
      and(
        eq(schema.civilianRecords.recordType, recordType),
        ilike(schema.characters.displayName, like)
      )
    )
    .orderBy(desc(schema.civilianRecords.occurredAt))
    .limit(GROUP_LIMIT);
  return rows;
}

async function searchBolos(like: string, plateLike: string) {
  const rows = await db
    .select({
      id: schema.cadBolos.id,
      type: schema.cadBolos.type,
      title: schema.cadBolos.title,
      characterName: schema.characters.displayName,
      vehiclePlate: schema.vehicles.plate,
      // Search only ever returns live, unexpired BOLOs (see the filter below), so the
      // useful thing to show alongside one is how long it has left to run.
      expiresAt: schema.cadBolos.expiresAt
    })
    .from(schema.cadBolos)
    .leftJoin(schema.characters, eq(schema.cadBolos.characterId, schema.characters.id))
    .leftJoin(schema.vehicles, eq(schema.cadBolos.vehicleId, schema.vehicles.id))
    .where(
      and(
        activeBoloFilter(),
        or(
          ilike(schema.cadBolos.title, like),
          ilike(schema.characters.displayName, like),
          ilike(schema.vehicles.plate, plateLike)
        ) as SQL
      )
    )
    .orderBy(desc(schema.cadBolos.createdAt))
    .limit(GROUP_LIMIT);
  return rows;
}
