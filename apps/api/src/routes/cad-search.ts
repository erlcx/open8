import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, gt, ilike, isNull, or, type SQL } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import { cadCapabilities, type CadCapabilities } from "@openten8/permissions";

import { getCommunityAccess } from "../lib/access";
import { requireRequestContext } from "../lib/context";
import { forbidden } from "../lib/errors";
import { optionalQueryString } from "../lib/parse";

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

      const query = optionalQueryString(request.query.q, "q", 120);
      if (!query) {
        return emptyResults();
      }

      const like = `%${query}%`;
      const plateLike = `%${query.trim().toUpperCase()}%`;

      const [characters, vehicles, citations, warrants, arrests, bolos] = await Promise.all([
        canReadCivilians(c) ? searchCharacters(like) : [],
        canReadVehicles(c) ? searchVehicles(like, plateLike) : [],
        canReadRecordType(c, "citation") ? searchRecords("citation", like) : [],
        canReadRecordType(c, "warrant") ? searchRecords("warrant", like) : [],
        canReadRecordType(c, "arrest") ? searchRecords("arrest", like) : [],
        canReadBolos(c) ? searchBolos(like, plateLike) : []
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

async function searchCharacters(like: string) {
  const rows = await db
    .select({
      id: schema.characters.id,
      displayName: schema.characters.displayName,
      idPhotoUrl: schema.characters.idPhotoUrl,
      ownerName: schema.platformAccounts.displayName,
      ownerRobloxUserId: schema.platformAccounts.robloxUserId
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
    .orderBy(desc(schema.characters.createdAt))
    .limit(GROUP_LIMIT);
  return rows;
}

async function searchVehicles(like: string, plateLike: string) {
  const rows = await db
    .select({
      id: schema.vehicles.id,
      plate: schema.vehicles.plate,
      characterId: schema.characters.id,
      characterName: schema.characters.displayName
    })
    .from(schema.vehicles)
    .innerJoin(schema.characters, eq(schema.vehicles.characterId, schema.characters.id))
    .where(
      and(
        isNull(schema.vehicles.archivedAt),
        or(ilike(schema.vehicles.plate, plateLike), ilike(schema.characters.displayName, like))
      )
    )
    .orderBy(desc(schema.vehicles.createdAt))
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
        eq(schema.cadBolos.active, true),
        or(isNull(schema.cadBolos.expiresAt), gt(schema.cadBolos.expiresAt, new Date())),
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
