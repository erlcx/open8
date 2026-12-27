import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq, exists, ilike, inArray, isNull, ne, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
import { cadCapabilities, type CadCapabilities } from "@open8/permissions";
import {
  citationStatuses,
  warrantStatuses,
  type CadModule,
  type CivilianRecordStatus
} from "@open8/types";

import { getCommunityAccess, type CommunityAccess } from "../lib/access";
import { writeAudit } from "../lib/audit";
import { requireCadModule } from "../lib/cad-access";
import { loadCadModules } from "../lib/cad-settings";
import { requireRequestContext } from "../lib/context";
import { blocked, conflict, forbidden, notFound, validationError } from "../lib/errors";
import { listFieldDefinitions, loadFieldDefinitions, type FieldScope } from "../lib/field-definitions";
import {
  isUuid,
  optionalNullableString,
  optionalQueryString,
  parseObject,
  parseValues,
  requiredString,
  requireUuid
} from "../lib/parse";
import { resolveLookups } from "../lib/record-lookups";
import { normalizeFieldValues } from "../lib/record-schema";
import { uploadedImage } from "../lib/uploaded-image";
import { characterHasBolo, loadActiveBolos, seesBolos, vehicleHasBolo } from "./cad-bolos";

/**
 * The CAD operational surface over the shared civilian-records model:
 * a LEO with `cad.*` capabilities looks up *anyone's* characters/vehicles and
 * layers law-enforcement state (vehicle flags + officer notes) on top. This is a
 * distinct access model from the CMS routes (which gate on `cms.records.*` and
 * are built around "a member manages their own records"), so it lives in its own
 * route. Every write here is a staff/LEO action and is therefore always audited.
 *
 * Live game state is cross-referenced in the CAD frontend against the
 * single SSE subscription, not here — these endpoints only expose the join keys
 * (a character's owning-member Roblox id; a vehicle's plate) so the workspace can
 * match in-game presence as complementary, non-authoritative data.
 */

/** Civilians and vehicles are also looked up to file these against them. */
const recordModules: CadModule[] = ["bolos", "warrants", "citations", "arrests"];

interface CharacterParams {
  characterId: string;
}

interface VehicleParams {
  vehicleId: string;
}

interface FlagParams extends VehicleParams {
  flagId: string;
}

interface NoteParams extends VehicleParams {
  noteId: string;
}

interface DatasetParams {
  datasetId: string;
}

interface RecordTypeParams {
  recordType: string;
}

interface RecordParams extends RecordTypeParams {
  recordId: string;
}

interface RecordListQuery {
  search?: string;
  characterId?: string;
  status?: string;
}

export async function registerCadRecordRoutes(app: FastifyInstance) {
  // --- civilians (characters) -------------------------------------------------

  /** Characters by name with who plays them, wanted ones first. */
  app.get(
    "/v1/cad/civilians",
    async (request: FastifyRequest<{ Querystring: { search?: string } }>) => {
      const { access } = await requireCadAccess(request, "civilians", "vehicles", ...recordModules);
      requireCivilianRead(access);

      const search = optionalQueryString(request.query.search, "search", 120);
      const filters = [
        isNull(schema.characters.archivedAt),
        search ? ilike(schema.characters.displayName, `%${search}%`) : undefined
      ].filter(Boolean);
      const hasBolo = (await seesBolos(access)) ? characterHasBolo() : no;
      const hasWarrant = (await readableRecordTypes(access)).includes("warrant") ? hasActiveWarrant() : no;

      const [rows, fields] = await Promise.all([
        db
          .select({ character: schema.characters, owner: ownerColumns, hasBolo, hasWarrant })
          .from(schema.characters)
          .innerJoin(
            schema.communityMemberships,
            eq(schema.characters.membershipId, schema.communityMemberships.id)
          )
          .innerJoin(
            schema.platformAccounts,
            eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
          )
          .where(and(...filters))
          .orderBy(desc(sql`${hasBolo} or ${hasWarrant}`), desc(schema.characters.createdAt))
          .limit(100),
        listFieldDefinitions(db, characterScope())
      ]);

      return {
        characters: rows.map(({ character, owner, ...wanted }) => ({
          ...character,
          ...wanted,
          owner: mapOwner(owner)
        })),
        fields
      };
    }
  );

  /**
   * Finding a character for a form: enough to pick the right one. Whoever may look people up
   * also sees who plays them.
   */
  app.get(
    "/v1/cad/character-names",
    async (request: FastifyRequest<{ Querystring: { search?: string } }>) => {
      const { access } = await requireCadAccess(request, "civilians", "vehicles", ...recordModules);
      const c = caps(access);
      const looksUp = c.canReadRecords || c.canManageCivilians;
      const writes =
        c.canManageCitations ||
        c.canManageWarrants ||
        c.canManageArrests ||
        c.canManageBolos ||
        c.canManageVehicles;
      if (!looksUp && !writes) throw forbidden();

      const search = optionalQueryString(request.query.search, "search", 120);
      const rows = await db
        .select({
          id: schema.characters.id,
          displayName: schema.characters.displayName,
          idPhotoUrl: schema.characters.idPhotoUrl,
          playedBy: schema.platformAccounts.displayName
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
        .where(
          and(
            isNull(schema.characters.archivedAt),
            search ? ilike(schema.characters.displayName, `%${search}%`) : undefined
          )
        )
        .orderBy(schema.characters.displayName, schema.characters.id)
        .limit(50);
      return {
        characters: rows.map(({ playedBy, ...character }) =>
          looksUp ? { ...character, playedBy } : character
        )
      };
    }
  );

  /**
   * A full civilian profile: the character + its configured fields, the owning
   * member (incl. the Roblox id used for the live in-game cross-reference), and
   * the character's associated vehicles, licenses, and records.
   */
  app.get(
    "/v1/cad/civilians/:characterId",
    async (request: FastifyRequest<{ Params: CharacterParams }>) => {
      const { access } = await requireCadAccess(request, "civilians");
      requireCivilianRead(access);
      const { character, owner } = await ensureCharacterWithOwner(request.params.characterId);

      const readable = await readableRecordTypes(access);

      const [fields, vehicleFields, citation, warrant, arrest, vehicles, licenses, records] = await Promise.all([
        listFieldDefinitions(db, characterScope()),
        listFieldDefinitions(db, vehicleScope()),
        listFieldDefinitions(db, recordScope("citation")),
        listFieldDefinitions(db, recordScope("warrant")),
        listFieldDefinitions(db, recordScope("arrest")),
        db
          .select()
          .from(schema.vehicles)
          .where(and(eq(schema.vehicles.characterId, character.id), isNull(schema.vehicles.archivedAt)))
          .orderBy(desc(schema.vehicles.createdAt)),
        db
          .select({ license: schema.licenses, licenseTypeName: schema.licenseTypes.name })
          .from(schema.licenses)
          .innerJoin(schema.licenseTypes, eq(schema.licenses.licenseTypeId, schema.licenseTypes.id))
          .where(eq(schema.licenses.characterId, character.id))
          .orderBy(desc(schema.licenses.issuedAt)),
        db
          .select()
          .from(schema.civilianRecords)
          .where(
            and(
              eq(schema.civilianRecords.characterId, character.id),
              inArray(schema.civilianRecords.recordType, readable)
            )
          )
          .orderBy(desc(schema.civilianRecords.occurredAt))
      ]);

      const vehicleIds = vehicles.map((vehicle) => vehicle.id);
      const [flagLabels, bolos] = await Promise.all([
        activeFlagLabels(vehicleIds),
        loadActiveBolos(access, { characterId: character.id, vehicleIds })
      ]);

      return {
        character,
        fields,
        owner,
        vehicles: vehicles.map((vehicle) => ({
          ...vehicle,
          flagLabels: flagLabels.get(vehicle.id) ?? []
        })),
        vehicleFields,
        licenses: licenses.map((row) => ({ ...row.license, licenseTypeName: row.licenseTypeName })),
        records,
        recordFields: { citation, warrant, arrest },
        bolos
      };
    }
  );

  /** Staff create a character on a member's behalf (always audited). */
  app.post(
    "/v1/cad/civilians",
    async (request: FastifyRequest) => {
      const { access, context } = await requireCadAccess(request, "civilians");
      requireCivilianManage(access);

      const input = parseCharacterBody(request.body, { requireCore: true });
      await ensureMembership(input.membershipId!);
      const scope = characterScope();

      const character = await db.transaction(async (tx) => {
        const definitions = await loadFieldDefinitions(tx, scope);
        const values = normalizeFieldValues(definitions, input.values);

        const [created] = await tx
          .insert(schema.characters)
          .values({
            membershipId: input.membershipId!,
            displayName: input.displayName!,
            idPhotoUrl: input.idPhotoUrl ?? null,
            values,
            createdByAccountId: context.account.id
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "character.created",
          objectType: "character",
          objectId: created.id,
          metadata: { membershipId: input.membershipId, character: created, source: "cad" }
        });

        return created;
      });

      return { character };
    }
  );

  /** Staff edit a character (always audited). */
  app.patch(
    "/v1/cad/civilians/:characterId",
    async (request: FastifyRequest<{ Params: CharacterParams }>) => {
      const { access, context } = await requireCadAccess(request, "civilians");
      requireCivilianManage(access);
      const { character: current } = await ensureCharacterWithOwner(request.params.characterId);

      const input = parseCharacterBody(request.body, { requireCore: false });
      const scope = characterScope();

      const character = await db.transaction(async (tx) => {
        const patch: Partial<typeof schema.characters.$inferInsert> = { updatedAt: new Date() };
        if (input.displayName !== undefined) patch.displayName = input.displayName;
        if (input.idPhotoUrl !== undefined) patch.idPhotoUrl = input.idPhotoUrl;
        if (input.valuesProvided) {
          const definitions = await loadFieldDefinitions(tx, scope);
          patch.values = normalizeFieldValues(definitions, input.values);
        }

        const [updated] = await tx
          .update(schema.characters)
          .set(patch)
          .where(eq(schema.characters.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "character.updated",
          objectType: "character",
          objectId: updated.id,
          metadata: { membershipId: current.membershipId, previous: current, next: updated, source: "cad" }
        });

        return updated;
      });

      return { character };
    }
  );

  /**
   * Active-member picker source for "create on a member's behalf" — minimal
   * identity fields only. Gated on civilian-manage (the only capability that
   * creates characters on behalf).
   */
  app.get(
    "/v1/cad/members",
    async (request: FastifyRequest<{ Querystring: { search?: string } }>) => {
      const { access } = await requireCadAccess(request, "civilians");
      requireCivilianManage(access);

      const search = optionalQueryString(request.query.search, "search", 120);
      const filters = [
        eq(schema.communityMemberships.status, "active"),
        search
          ? or(
              ilike(schema.platformAccounts.displayName, `%${search}%`),
              ilike(schema.communityMemberships.displayName, `%${search}%`),
              ilike(schema.platformAccounts.robloxUsername, `%${search}%`)
            )
          : undefined
      ].filter(Boolean);

      const rows = await db
        .select(ownerColumns)
        .from(schema.communityMemberships)
        .innerJoin(
          schema.platformAccounts,
          eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
        )
        .where(and(...filters))
        .orderBy(asc(schema.platformAccounts.displayName))
        .limit(20);

      return { members: rows.map(mapOwner) };
    }
  );

  // --- vehicles ---------------------------------------------------------------

  /**
   * Vehicles by plate, by owner, or by `search`: words that may each be in the plate, the
   * owner's name or what the vehicle looks like ("red bmw okafor"). Ones to stop come first.
   */
  app.get(
    "/v1/cad/vehicles",
    async (request: FastifyRequest<{ Querystring: { search?: string; plate?: string; owner?: string } }>) => {
      const { access } = await requireCadAccess(request, "vehicles", "bolos");
      requireVehicleRead(access);

      const search = optionalQueryString(request.query.search, "search", 120);
      const plate = optionalQueryString(request.query.plate, "plate", 40);
      const owner = optionalQueryString(request.query.owner, "owner", 120);
      const filters = [
        isNull(schema.vehicles.archivedAt),
        plate ? ilike(schema.vehicles.plate, `%${normalizePlate(plate)}%`) : undefined,
        owner ? ilike(schema.characters.displayName, `%${owner}%`) : undefined,
        ...(search?.split(/\s+/).filter(Boolean) ?? []).map((word) =>
          or(
            ilike(schema.vehicles.plate, `%${word}%`),
            ilike(schema.characters.displayName, `%${word}%`),
            valuesContain(schema.vehicles.values, word)
          )
        )
      ].filter(Boolean);
      const hasBolo = (await seesBolos(access)) ? vehicleHasBolo() : no;
      const isFlagged = sql<boolean>`${exists(
        db
          .select({ id: schema.vehicleFlags.id })
          .from(schema.vehicleFlags)
          .where(and(eq(schema.vehicleFlags.vehicleId, schema.vehicles.id), eq(schema.vehicleFlags.active, true)))
      )}`;

      const [rows, fields] = await Promise.all([
        db
          .select({
            vehicle: schema.vehicles,
            character: recordCharacterColumns,
            hasBolo
          })
          .from(schema.vehicles)
          .innerJoin(schema.characters, eq(schema.vehicles.characterId, schema.characters.id))
          .where(and(...filters))
          .orderBy(desc(sql`${hasBolo} or ${isFlagged}`), desc(schema.vehicles.createdAt))
          .limit(100),
        listFieldDefinitions(db, vehicleScope())
      ]);

      const flagLabels = await activeFlagLabels(rows.map((row) => row.vehicle.id));

      return {
        vehicles: rows.map((row) => ({
          ...row.vehicle,
          character: row.character,
          hasBolo: row.hasBolo,
          flagLabels: flagLabels.get(row.vehicle.id) ?? []
        })),
        fields
      };
    }
  );

  /** Vehicle detail: configured fields, owner, flags, and officer notes. */
  app.get(
    "/v1/cad/vehicles/:vehicleId",
    async (request: FastifyRequest<{ Params: VehicleParams }>) => {
      const { access } = await requireCadAccess(request, "vehicles");
      requireVehicleRead(access);
      const { vehicle, character, owner } = await ensureVehicleWithOwner(request.params.vehicleId);

      const seesWarrants = (await readableRecordTypes(access)).includes("warrant");

      const [fields, flags, notes, bolos, activeWarrants] = await Promise.all([
        listFieldDefinitions(db, vehicleScope()),
        db
          .select()
          .from(schema.vehicleFlags)
          .where(eq(schema.vehicleFlags.vehicleId, vehicle.id))
          .orderBy(desc(schema.vehicleFlags.active), desc(schema.vehicleFlags.createdAt)),
        db
          .select()
          .from(schema.vehicleNotes)
          .where(and(eq(schema.vehicleNotes.vehicleId, vehicle.id), isNull(schema.vehicleNotes.archivedAt)))
          .orderBy(desc(schema.vehicleNotes.createdAt)),
        loadActiveBolos(access, { characterId: character.id, vehicleIds: [vehicle.id] }),
        seesWarrants
          ? db.$count(
              schema.civilianRecords,
              and(activeWarrantFilter, eq(schema.civilianRecords.characterId, character.id))
            )
          : 0
      ]);

      const names = await resolveAccountNames([
        ...flags.flatMap((flag) => [flag.raisedByAccountId, flag.clearedByAccountId]),
        ...notes.map((note) => note.authorAccountId)
      ]);

      return {
        vehicle: { ...vehicle, character: { ...character, activeWarrants } },
        fields,
        owner,
        flags: flags.map((flag) => ({
          ...flag,
          raisedByName: flag.raisedByAccountId ? names.get(flag.raisedByAccountId) ?? null : null,
          clearedByName: flag.clearedByAccountId ? names.get(flag.clearedByAccountId) ?? null : null
        })),
        bolos,
        notes: notes.map((note) => ({
          ...note,
          authorName: note.authorAccountId ? names.get(note.authorAccountId) ?? null : null
        }))
      };
    }
  );

  /** Register a vehicle against a character (always audited). */
  app.post(
    "/v1/cad/vehicles",
    async (request: FastifyRequest) => {
      const { access, context } = await requireCadAccess(request, "vehicles");
      requireVehicleManage(access);

      const input = parseVehicleBody(request.body, { requireCore: true });
      const character = await ensureCharacter(input.characterId!);
      const plate = normalizePlate(input.plate!);
      await ensurePlateAvailable(db, plate);
      const scope = vehicleScope();

      const vehicle = await db.transaction(async (tx) => {
        const definitions = await loadFieldDefinitions(tx, scope);
        const values = normalizeFieldValues(definitions, input.values);

        const [created] = await tx
          .insert(schema.vehicles)
          .values({
            characterId: character.id,
            plate,
            values,
            createdByAccountId: context.account.id
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "vehicle.created",
          objectType: "vehicle",
          objectId: created.id,
          metadata: { characterId: character.id, vehicle: created, source: "cad" }
        });

        return created;
      });

      return { vehicle };
    }
  );

  /** Edit a vehicle's plate / configured fields (always audited). */
  app.patch(
    "/v1/cad/vehicles/:vehicleId",
    async (request: FastifyRequest<{ Params: VehicleParams }>) => {
      const { access, context } = await requireCadAccess(request, "vehicles");
      requireVehicleManage(access);
      const { vehicle: current, character } = await ensureVehicleWithOwner(
        request.params.vehicleId
      );

      const input = parseVehicleBody(request.body, { requireCore: false });
      const scope = vehicleScope();

      const vehicle = await db.transaction(async (tx) => {
        const patch: Partial<typeof schema.vehicles.$inferInsert> = { updatedAt: new Date() };
        if (input.plate !== undefined) {
          const plate = normalizePlate(input.plate);
          await ensurePlateAvailable(tx, plate, current.id);
          patch.plate = plate;
        }
        if (input.valuesProvided) {
          const definitions = await loadFieldDefinitions(tx, scope);
          patch.values = normalizeFieldValues(definitions, input.values);
        }

        const [updated] = await tx
          .update(schema.vehicles)
          .set(patch)
          .where(eq(schema.vehicles.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "vehicle.updated",
          objectType: "vehicle",
          objectId: updated.id,
          metadata: { characterId: character.id, previous: current, next: updated, source: "cad" }
        });

        return updated;
      });

      return { vehicle };
    }
  );

  /** Raise a law-enforcement flag on a vehicle. */
  app.post(
    "/v1/cad/vehicles/:vehicleId/flags",
    async (request: FastifyRequest<{ Params: VehicleParams }>) => {
      const { access, context } = await requireCadAccess(request, "vehicles");
      requireVehicleManage(access);
      const { vehicle } = await ensureVehicleWithOwner(request.params.vehicleId);

      const input = parseFlagBody(request.body);

      const flag = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(schema.vehicleFlags)
          .values({
            vehicleId: vehicle.id,
            label: input.label,
            reason: input.reason ?? null,
            raisedByAccountId: context.account.id
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "vehicle.flagged",
          objectType: "vehicle_flag",
          objectId: created.id,
          metadata: { vehicleId: vehicle.id, label: created.label, reason: created.reason }
        });

        return created;
      });

      return {
        flag: { ...flag, raisedByName: context.account.displayName, clearedByName: null }
      };
    }
  );

  /** Clear an active flag on a vehicle. */
  app.post(
    "/v1/cad/vehicles/:vehicleId/flags/:flagId/clear",
    async (request: FastifyRequest<{ Params: FlagParams }>) => {
      const { access, context } = await requireCadAccess(request, "vehicles");
      requireVehicleManage(access);
      const { vehicle } = await ensureVehicleWithOwner(request.params.vehicleId);
      const current = await ensureFlag(vehicle.id, request.params.flagId);
      if (!current.active) {
        throw blocked("This flag is already cleared");
      }

      const flag = await db.transaction(async (tx) => {
        const now = new Date();
        const [updated] = await tx
          .update(schema.vehicleFlags)
          .set({ active: false, clearedAt: now, clearedByAccountId: context.account.id, updatedAt: now })
          .where(eq(schema.vehicleFlags.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "vehicle.flag_cleared",
          objectType: "vehicle_flag",
          objectId: updated.id,
          metadata: { vehicleId: vehicle.id, label: updated.label }
        });

        return updated;
      });

      return { flag };
    }
  );

  /** Add an officer note to a vehicle. */
  app.post(
    "/v1/cad/vehicles/:vehicleId/notes",
    async (request: FastifyRequest<{ Params: VehicleParams }>) => {
      const { access, context } = await requireCadAccess(request, "vehicles");
      requireVehicleManage(access);
      const { vehicle } = await ensureVehicleWithOwner(request.params.vehicleId);

      const body = requiredString(parseObject(request.body).body, "body", 1, 2000);

      const note = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(schema.vehicleNotes)
          .values({
            vehicleId: vehicle.id,
            body,
            authorAccountId: context.account.id
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "vehicle.note_added",
          objectType: "vehicle_note",
          objectId: created.id,
          metadata: { vehicleId: vehicle.id }
        });

        return created;
      });

      return { note: { ...note, authorName: context.account.displayName } };
    }
  );

  /** Remove (soft-archive) an officer note. */
  app.delete(
    "/v1/cad/vehicles/:vehicleId/notes/:noteId",
    async (request: FastifyRequest<{ Params: NoteParams }>) => {
      const { access, context } = await requireCadAccess(request, "vehicles");
      requireVehicleManage(access);
      const { vehicle } = await ensureVehicleWithOwner(request.params.vehicleId);
      const note = await ensureNote(vehicle.id, request.params.noteId);

      await db.transaction(async (tx) => {
        await tx
          .update(schema.vehicleNotes)
          .set({
            archivedAt: new Date(),
            archivedByAccountId: context.account.id,
            updatedAt: new Date()
          })
          .where(eq(schema.vehicleNotes.id, note.id));

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "vehicle.note_removed",
          objectType: "vehicle_note",
          objectId: note.id,
          metadata: { vehicleId: vehicle.id }
        });
      });

      return { ok: true };
    }
  );

  // --- law-enforcement records (citation / warrant / arrest) -----------------

  /**
   * The CAD operational surface over the citation/warrant/arrest record
   * types (`civilianRecords`). Distinct from the CMS `records` route: a LEO with the
   * per-type `cad.*` capability reads/writes *anyone's* records community-wide, with
   * the LEO lifecycle (status transitions, officer attribution, lookup auto-fill at
   * creation) layered on the same configured fields — not a second record model.
   */

  /** List a record type community-wide (filter by status and character, search names and what was written). */
  app.get(
    "/v1/cad/records/:recordType",
    async (request: FastifyRequest<{ Params: RecordTypeParams; Querystring: RecordListQuery }>) => {
      const recordType = parseCadRecordType(request.params.recordType);
      const { access } = await requireCadAccess(request, `${recordType}s`);
      requireRecordRead(access, recordType);

      const search = optionalQueryString(request.query.search, "search", 120);
      const characterFilter = optionalQueryString(request.query.characterId, "characterId", 36);
      const status = parseRecordStatusQuery(request.query.status, recordType);

      const filters = [
        eq(schema.civilianRecords.recordType, recordType),
        characterFilter
          ? eq(schema.civilianRecords.characterId, requireUuid(characterFilter, "characterId"))
          : undefined,
        status ? eq(schema.civilianRecords.status, status) : undefined,
        search
          ? or(
              ilike(schema.characters.displayName, `%${search}%`),
              valuesContain(schema.civilianRecords.values, search)
            )
          : undefined
      ].filter(Boolean);

      const [rows, fields] = await Promise.all([
        db
          .select({ record: schema.civilianRecords, character: recordCharacterColumns, owner: ownerColumns })
          .from(schema.civilianRecords)
          .innerJoin(schema.characters, eq(schema.civilianRecords.characterId, schema.characters.id))
          .innerJoin(
            schema.communityMemberships,
            eq(schema.characters.membershipId, schema.communityMemberships.id)
          )
          .innerJoin(
            schema.platformAccounts,
            eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
          )
          .where(and(...filters))
          .orderBy(desc(schema.civilianRecords.occurredAt))
          .limit(200),
        listFieldDefinitions(db, recordScope(recordType))
      ]);

      const issuerNames = await resolveAccountNames(rows.map((row) => row.record.issuedByAccountId));

      return {
        records: rows.map((row) => ({
          ...row.record,
          character: row.character,
          owner: mapOwner(row.owner),
          issuedByName: row.record.issuedByAccountId
            ? issuerNames.get(row.record.issuedByAccountId) ?? null
            : null
        })),
        fields
      };
    }
  );

  /** Record detail: the record, its configured fields, subject character + owner. */
  app.get(
    "/v1/cad/records/:recordType/:recordId",
    async (request: FastifyRequest<{ Params: RecordParams }>) => {
      const recordType = parseCadRecordType(request.params.recordType);
      const { access } = await requireCadAccess(request, `${recordType}s`);
      requireRecordRead(access, recordType);

      const { record, character, owner } = await ensureRecordWithOwner(
        recordType,
        request.params.recordId
      );

      const fields = await listFieldDefinitions(db, recordScope(recordType));
      const issuedByName = record.issuedByAccountId
        ? (await resolveAccountNames([record.issuedByAccountId])).get(record.issuedByAccountId) ?? null
        : null;

      return { record: { ...record, character, issuedByName }, fields, owner };
    }
  );

  /** Create a record against a subject character (officer attribution + auto-fill). */
  app.post(
    "/v1/cad/records/:recordType",
    async (request: FastifyRequest<{ Params: RecordTypeParams }>) => {
      const recordType = parseCadRecordType(request.params.recordType);
      const { access, context } = await requireCadAccess(request, `${recordType}s`);
      requireRecordManage(access, recordType);

      const input = parseRecordBody(request.body, recordType, { requireCore: true });
      const character = await ensureCharacter(input.characterId!);
      const scope = recordScope(recordType);

      const record = await db.transaction(async (tx) => {
        const definitions = await loadFieldDefinitions(tx, scope);
        // Lookup fields are validated against their bound dataset; on creation the
        // configured auto-fill mapping seeds editable starting values the caller's
        // own values override (e.g. penal code → fine/charges).
        const autoFill = await resolveLookups(tx, definitions, input.values, true);
        const values = normalizeFieldValues(definitions, { ...autoFill, ...input.values });

        const [created] = await tx
          .insert(schema.civilianRecords)
          .values({
            recordType,
            characterId: character.id,
            status: input.status ?? initialRecordStatus(recordType),
            occurredAt: input.occurredAt ?? undefined,
            issuedByAccountId: context.account.id,
            values
          })
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "record.created",
          objectType: recordType,
          objectId: created.id,
          metadata: { recordType, characterId: character.id, source: "cad", record: created }
        });

        return created;
      });

      return { record };
    }
  );

  /** Edit a record's configured fields and/or occurred-at. */
  app.patch(
    "/v1/cad/records/:recordType/:recordId",
    async (request: FastifyRequest<{ Params: RecordParams }>) => {
      const recordType = parseCadRecordType(request.params.recordType);
      const { access, context } = await requireCadAccess(request, `${recordType}s`);
      requireRecordManage(access, recordType);

      const { record: current } = await ensureRecordWithOwner(recordType, request.params.recordId);
      const input = parseRecordBody(request.body, recordType, { requireCore: false });
      if (input.occurredAt === undefined && !input.valuesProvided) {
        throw validationError("At least one field must be provided");
      }
      const scope = recordScope(recordType);

      const record = await db.transaction(async (tx) => {
        const patch: Partial<typeof schema.civilianRecords.$inferInsert> = { updatedAt: new Date() };
        if (input.occurredAt !== undefined) patch.occurredAt = input.occurredAt;
        if (input.valuesProvided) {
          const definitions = await loadFieldDefinitions(tx, scope);
          // Validate lookup references on edit, but don't re-run auto-fill.
          await resolveLookups(tx, definitions, input.values, false);
          patch.values = normalizeFieldValues(definitions, input.values);
        }

        const [updated] = await tx
          .update(schema.civilianRecords)
          .set(patch)
          .where(eq(schema.civilianRecords.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "record.updated",
          objectType: recordType,
          objectId: updated.id,
          metadata: { recordType, source: "cad", previous: current, next: updated }
        });

        return updated;
      });

      return { record };
    }
  );

  /** Transition a record's lifecycle status (citation → paid/voided, warrant → served/expired/voided). */
  app.post(
    "/v1/cad/records/:recordType/:recordId/status",
    async (request: FastifyRequest<{ Params: RecordParams }>) => {
      const recordType = parseCadRecordType(request.params.recordType);
      const { access, context } = await requireCadAccess(request, `${recordType}s`);
      requireRecordManage(access, recordType);
      if (statusesFor(recordType).length === 0) {
        throw validationError(`${recordType} records don't have a status`);
      }

      const { record: current } = await ensureRecordWithOwner(recordType, request.params.recordId);

      const next = parseRecordStatus(parseObject(request.body).status, recordType);
      const allowed = RECORD_TRANSITIONS[recordType][current.status ?? ""] ?? [];
      if (next !== current.status && !allowed.includes(next)) {
        throw blocked(`A ${recordType} can't move from ${current.status ?? "unset"} to ${next}.`);
      }

      const record = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(schema.civilianRecords)
          .set({ status: next, updatedAt: new Date() })
          .where(eq(schema.civilianRecords.id, current.id))
          .returning();

        await writeAudit(tx, {
          actorAccountId: context.account.id,
          area: "record",
          action: "record.updated",
          objectType: recordType,
          objectId: updated.id,
          metadata: { recordType, source: "cad", transition: { from: current.status, to: next } }
        });

        return updated;
      });

      return { record };
    }
  );

  // --- dataset read (for lookup fields) --------------------------------------

  /**
   * Read a dataset (entries + its field schema) for a configured `lookup` field
   * to render and auto-fill in the CAD, without granting CMS dataset perms.
   */
  app.get(
    "/v1/cad/datasets/:datasetId",
    async (request: FastifyRequest<{ Params: DatasetParams }>) => {
      const { access } = await requireCadAccess(request, "civilians", "vehicles", ...recordModules);
      const dataset = await ensureDataset(request.params.datasetId);
      await requireDatasetRead(access, dataset.id);
      const [fields, entries] = await Promise.all([
        listFieldDefinitions(db, datasetScope(dataset)),
        db
          .select()
          .from(schema.datasetEntries)
          .where(eq(schema.datasetEntries.datasetId, dataset.id))
          .orderBy(asc(schema.datasetEntries.createdAt))
      ]);

      return { dataset: { ...dataset, fields, entries } };
    }
  );
}

// --- access + capability gates ------------------------------------------------

/** `modules`: the ones this route serves. It works while any of them is on. */
async function requireCadAccess(request: FastifyRequest, ...modules: CadModule[]) {
  const context = await requireRequestContext(request);
  const access = await getCommunityAccess(context);
  await requireCadModule(...modules);
  return { context, access };
}

function caps(access: CommunityAccess): CadCapabilities {
  return cadCapabilities(access.subject);
}

function requireCivilianRead(access: CommunityAccess) {
  const c = caps(access);
  if (!c.canReadRecords && !c.canManageCivilians) throw forbidden();
}

function requireCivilianManage(access: CommunityAccess) {
  if (!caps(access).canManageCivilians) throw forbidden();
}

function requireVehicleRead(access: CommunityAccess) {
  const c = caps(access);
  if (!c.canReadRecords && !c.canManageVehicles) throw forbidden();
}

function requireVehicleManage(access: CommunityAccess) {
  if (!caps(access).canManageVehicles) throw forbidden();
}

/**
 * People who work with characters, vehicles or records may read any list the forms use.
 * Someone who only writes one kind of record may read the lists its own form asks for.
 */
async function requireDatasetRead(access: CommunityAccess, datasetId: string) {
  const c = caps(access);
  if (c.canReadRecords || c.canManageCivilians || c.canManageVehicles) return;
  const writes = CAD_RECORD_TYPES.filter((type) => recordManageCapability(access, type));
  if (writes.length > 0) {
    const field = await db.query.recordFieldDefinitions.findFirst({
      where: and(
        inArray(schema.recordFieldDefinitions.recordType, writes),
        eq(schema.recordFieldDefinitions.type, "lookup"),
        sql`${schema.recordFieldDefinitions.config}->>'datasetId' = ${datasetId}`
      )
    });
    if (field) return;
  }
  throw forbidden();
}

/** The per-type manage capability for a citation/warrant/arrest. */
function recordManageCapability(access: CommunityAccess, recordType: CadRecordType): boolean {
  const c = caps(access);
  if (recordType === "citation") return c.canManageCitations;
  if (recordType === "warrant") return c.canManageWarrants;
  return c.canManageArrests;
}

/** Read a record type: the general read capability or the per-type manage one. */
function requireRecordRead(access: CommunityAccess, recordType: CadRecordType) {
  if (!caps(access).canReadRecords && !recordManageCapability(access, recordType)) throw forbidden();
}

/** The record types this member may read, leaving out ones the community turned off. */
async function readableRecordTypes(access: CommunityAccess): Promise<CadRecordType[]> {
  const modules = await loadCadModules();
  return CAD_RECORD_TYPES.filter(
    (type) => modules[`${type}s`] && (caps(access).canReadRecords || recordManageCapability(access, type))
  );
}

/** Write a record type: the per-type manage capability. */
function requireRecordManage(access: CommunityAccess, recordType: CadRecordType) {
  if (!recordManageCapability(access, recordType)) throw forbidden();
}

// --- field scopes -------------------------------------------------------------

function characterScope(): FieldScope {
  return { recordType: "character", targetId: null };
}

function vehicleScope(): FieldScope {
  return { recordType: "vehicle", targetId: null };
}

function datasetScope(dataset: { id: string }): FieldScope {
  return { recordType: "dataset", targetId: dataset.id };
}

// --- law-enforcement record types + lifecycle ---------------------------------

/** The first-class civilian record types the CAD LEO surface operates on. */
const CAD_RECORD_TYPES = ["citation", "warrant", "arrest"] as const;
type CadRecordType = (typeof CAD_RECORD_TYPES)[number];

function parseCadRecordType(value: string): CadRecordType {
  if (!(CAD_RECORD_TYPES as readonly string[]).includes(value)) {
    throw notFound("Record type was not found");
  }
  return value as CadRecordType;
}

function recordScope(recordType: CadRecordType): FieldScope {
  return { recordType, targetId: null };
}

/** Valid status values for a record type; arrests have no status lifecycle. */
function statusesFor(recordType: CadRecordType): readonly string[] {
  if (recordType === "citation") return citationStatuses;
  if (recordType === "warrant") return warrantStatuses;
  return [];
}

const activeWarrantFilter = and(
  eq(schema.civilianRecords.recordType, "warrant"),
  eq(schema.civilianRecords.status, "active")
);

/** For a query over characters: whether there's a warrant out for them. */
function hasActiveWarrant() {
  const warrant = db
    .select({ id: schema.civilianRecords.id })
    .from(schema.civilianRecords)
    .where(and(activeWarrantFilter, eq(schema.civilianRecords.characterId, schema.characters.id)));
  return sql<boolean>`${exists(warrant)}`;
}

const no = sql<boolean>`false`;

/** Whether any filled-in field contains the text. Ids of picked list entries don't count. */
function valuesContain(values: AnyColumn, text: string): SQL {
  return sql`exists (
    select 1 from jsonb_each_text(${values}) as filled
    where filled.value ilike ${`%${text}%`} and filled.value !~ '^[0-9a-f]{8}-[0-9a-f]{4}-'
  )`;
}

/** The status a record opens in. */
function initialRecordStatus(recordType: CadRecordType): CivilianRecordStatus | null {
  if (recordType === "citation") return "issued";
  if (recordType === "warrant") return "active";
  return null;
}

/** Allowed forward lifecycle transitions per record type (from → permitted next). */
const RECORD_TRANSITIONS: Record<CadRecordType, Record<string, string[]>> = {
  citation: { issued: ["paid", "voided"] },
  warrant: { active: ["served", "expired", "voided"] },
  arrest: {}
};

/** The subject-character summary returned alongside a record. */
const recordCharacterColumns = {
  id: schema.characters.id,
  displayName: schema.characters.displayName,
  membershipId: schema.characters.membershipId
};

// --- owner identity (the live-match join key) ---------------------------------

const ownerColumns = {
  membershipId: schema.communityMemberships.id,
  membershipDisplayName: schema.communityMemberships.displayName,
  status: schema.communityMemberships.status,
  accountDisplayName: schema.platformAccounts.displayName,
  robloxUserId: schema.platformAccounts.robloxUserId,
  robloxUsername: schema.platformAccounts.robloxUsername
};

type OwnerRow = {
  membershipId: string;
  membershipDisplayName: string | null;
  status: (typeof schema.communityMemberships.$inferSelect)["status"];
  accountDisplayName: string;
  robloxUserId: string | null;
  robloxUsername: string | null;
};

function mapOwner(row: OwnerRow) {
  return {
    membershipId: row.membershipId,
    displayName: row.membershipDisplayName ?? row.accountDisplayName,
    robloxUserId: row.robloxUserId,
    robloxUsername: row.robloxUsername,
    status: row.status
  };
}

/** Resolve a set of account ids to display names in one query. */
async function resolveAccountNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();

  const rows = await db
    .select({ id: schema.platformAccounts.id, displayName: schema.platformAccounts.displayName })
    .from(schema.platformAccounts)
    .where(inArray(schema.platformAccounts.id, unique));

  return new Map(rows.map((row) => [row.id, row.displayName]));
}

/** What each of these vehicles is flagged for right now, newest first. */
async function activeFlagLabels(vehicleIds: string[]): Promise<Map<string, string[]>> {
  const labels = new Map<string, string[]>();
  const rows = await db
    .select({ vehicleId: schema.vehicleFlags.vehicleId, label: schema.vehicleFlags.label })
    .from(schema.vehicleFlags)
    .where(and(inArray(schema.vehicleFlags.vehicleId, vehicleIds), eq(schema.vehicleFlags.active, true)))
    .orderBy(desc(schema.vehicleFlags.createdAt));

  for (const { vehicleId, label } of rows) {
    labels.set(vehicleId, [...(labels.get(vehicleId) ?? []), label]);
  }
  return labels;
}

// --- plate + lookups ----------------------------------------------------------

/** Plates are stored uppercased + trimmed so uniqueness/search are case-insensitive. */
export function normalizePlate(value: string) {
  return value.trim().toUpperCase();
}

async function ensurePlateAvailable(tx: DbExecutor, plate: string, excludeId?: string) {
  const existing = await tx.query.vehicles.findFirst({
    where: and(
      eq(schema.vehicles.plate, plate),
      isNull(schema.vehicles.archivedAt),
      excludeId ? ne(schema.vehicles.id, excludeId) : undefined
    )
  });

  if (existing) {
    throw conflict(`Plate ${plate} is already registered in this community`);
  }
}

async function ensureCharacter(characterId: string) {
  if (!isUuid(characterId)) {
    throw notFound("Character was not found");
  }
  const character = await db.query.characters.findFirst({
    where: eq(schema.characters.id, characterId)
  });
  if (!character || character.archivedAt) {
    throw notFound("Character was not found");
  }
  return character;
}

async function ensureCharacterWithOwner(characterId: string) {
  if (!isUuid(characterId)) {
    throw notFound("Character was not found");
  }

  const row = await db
    .select({ character: schema.characters, owner: ownerColumns })
    .from(schema.characters)
    .innerJoin(
      schema.communityMemberships,
      eq(schema.characters.membershipId, schema.communityMemberships.id)
    )
    .innerJoin(
      schema.platformAccounts,
      eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
    )
    .where(eq(schema.characters.id, characterId))
    .limit(1);

  if (!row[0] || row[0].character.archivedAt) {
    throw notFound("Character was not found");
  }

  return { character: row[0].character, owner: mapOwner(row[0].owner) };
}

/**
 * The registered vehicle with this plate and what's out on it, for showing it with a call.
 * Null when it isn't registered or this member may not look vehicles up.
 */
export async function lookUpPlate(access: CommunityAccess, plate: string) {
  const c = caps(access);
  if (!c.canReadRecords && !c.canManageVehicles) return null;
  if (!(await loadCadModules()).vehicles) return null;
  const vehicle = await db.query.vehicles.findFirst({
    where: and(eq(schema.vehicles.plate, normalizePlate(plate)), isNull(schema.vehicles.archivedAt))
  });
  if (!vehicle) return null;
  const [character, bolos] = await Promise.all([
    db.query.characters.findFirst({ where: eq(schema.characters.id, vehicle.characterId) }),
    loadActiveBolos(access, { characterId: vehicle.characterId, vehicleIds: [vehicle.id] })
  ]);
  return {
    id: vehicle.id,
    plate: vehicle.plate,
    ownerId: vehicle.characterId,
    ownerName: character?.displayName ?? null,
    values: vehicle.values,
    bolos
  };
}

async function ensureVehicleWithOwner(vehicleId: string) {
  if (!isUuid(vehicleId)) {
    throw notFound("Vehicle was not found");
  }

  const row = await db
    .select({ vehicle: schema.vehicles, character: schema.characters, owner: ownerColumns })
    .from(schema.vehicles)
    .innerJoin(schema.characters, eq(schema.vehicles.characterId, schema.characters.id))
    .innerJoin(
      schema.communityMemberships,
      eq(schema.characters.membershipId, schema.communityMemberships.id)
    )
    .innerJoin(
      schema.platformAccounts,
      eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
    )
    .where(eq(schema.vehicles.id, vehicleId))
    .limit(1);

  if (!row[0] || row[0].vehicle.archivedAt) {
    throw notFound("Vehicle was not found");
  }

  return {
    vehicle: row[0].vehicle,
    character: {
      id: row[0].character.id,
      displayName: row[0].character.displayName,
      membershipId: row[0].character.membershipId
    },
    owner: mapOwner(row[0].owner)
  };
}

async function ensureRecordWithOwner(recordType: CadRecordType, recordId: string) {
  if (!isUuid(recordId)) {
    throw notFound("Record was not found");
  }

  const row = await db
    .select({ record: schema.civilianRecords, character: recordCharacterColumns, owner: ownerColumns })
    .from(schema.civilianRecords)
    .innerJoin(schema.characters, eq(schema.civilianRecords.characterId, schema.characters.id))
    .innerJoin(
      schema.communityMemberships,
      eq(schema.characters.membershipId, schema.communityMemberships.id)
    )
    .innerJoin(
      schema.platformAccounts,
      eq(schema.communityMemberships.accountId, schema.platformAccounts.id)
    )
    .where(
      and(
        eq(schema.civilianRecords.id, recordId),
        eq(schema.civilianRecords.recordType, recordType)
      )
    )
    .limit(1);

  if (!row[0]) {
    throw notFound("Record was not found");
  }

  return { record: row[0].record, character: row[0].character, owner: mapOwner(row[0].owner) };
}

async function ensureFlag(vehicleId: string, flagId: string) {
  if (!isUuid(flagId)) {
    throw notFound("Flag was not found");
  }
  const flag = await db.query.vehicleFlags.findFirst({
    where: and(eq(schema.vehicleFlags.id, flagId), eq(schema.vehicleFlags.vehicleId, vehicleId))
  });
  if (!flag) {
    throw notFound("Flag was not found");
  }
  return flag;
}

async function ensureNote(vehicleId: string, noteId: string) {
  if (!isUuid(noteId)) {
    throw notFound("Note was not found");
  }
  const note = await db.query.vehicleNotes.findFirst({
    where: and(eq(schema.vehicleNotes.id, noteId), eq(schema.vehicleNotes.vehicleId, vehicleId))
  });
  if (!note || note.archivedAt) {
    throw notFound("Note was not found");
  }
  return note;
}

async function ensureMembership(membershipId: string) {
  const membership = await db.query.communityMemberships.findFirst({
    where: eq(schema.communityMemberships.id, membershipId)
  });
  if (!membership) {
    throw notFound("Member was not found");
  }
  return membership;
}

async function ensureDataset(datasetId: string) {
  if (!isUuid(datasetId)) {
    throw notFound("Dataset was not found");
  }
  const dataset = await db.query.datasets.findFirst({
    where: eq(schema.datasets.id, datasetId)
  });
  if (!dataset) {
    throw notFound("Dataset was not found");
  }
  return dataset;
}

// --- body parsing -------------------------------------------------------------

interface CharacterBody {
  membershipId?: string;
  displayName?: string;
  idPhotoUrl?: string | null;
  values: Record<string, unknown>;
  valuesProvided: boolean;
}

function parseCharacterBody(body: unknown, opts: { requireCore: boolean }): CharacterBody {
  const value = parseObject(body);
  const idPhotoUrl = optionalNullableString(value.idPhotoUrl, "idPhotoUrl", 2048);
  return {
    membershipId: opts.requireCore ? requireUuid(value.membershipId, "membershipId") : undefined,
    displayName:
      opts.requireCore || value.displayName !== undefined
        ? requiredString(value.displayName, "displayName", 1, 120)
        : undefined,
    idPhotoUrl: idPhotoUrl && uploadedImage(idPhotoUrl, "idPhotoUrl"),
    values: parseValues(value),
    valuesProvided: value.values !== undefined
  };
}

interface VehicleBody {
  characterId?: string;
  plate?: string;
  values: Record<string, unknown>;
  valuesProvided: boolean;
}

function parseVehicleBody(body: unknown, opts: { requireCore: boolean }): VehicleBody {
  const value = parseObject(body);
  return {
    characterId: opts.requireCore ? requireUuid(value.characterId, "characterId") : undefined,
    plate:
      opts.requireCore || value.plate !== undefined
        ? requiredString(value.plate, "plate", 1, 16)
        : undefined,
    values: parseValues(value),
    valuesProvided: value.values !== undefined
  };
}

interface FlagBody {
  label: string;
  reason: string | null;
}

function parseFlagBody(body: unknown): FlagBody {
  const value = parseObject(body);
  return {
    label: requiredString(value.label, "label", 1, 60),
    reason: optionalNullableString(value.reason, "reason", 500) ?? null
  };
}

interface RecordBody {
  characterId?: string;
  status?: CivilianRecordStatus;
  occurredAt?: Date;
  values: Record<string, unknown>;
  valuesProvided: boolean;
}

function parseRecordBody(body: unknown, recordType: CadRecordType, opts: { requireCore: boolean }): RecordBody {
  const value = parseObject(body);
  return {
    characterId: opts.requireCore ? requireUuid(value.characterId, "characterId") : undefined,
    status: value.status !== undefined ? parseRecordStatus(value.status, recordType) : undefined,
    occurredAt: parseOptionalDate(value.occurredAt, "occurredAt"),
    values: parseValues(value),
    valuesProvided: value.values !== undefined
  };
}

function parseRecordStatus(value: unknown, recordType: CadRecordType): CivilianRecordStatus {
  const allowed = statusesFor(recordType);
  if (allowed.length === 0) {
    throw validationError(`${recordType} records don't have a status`);
  }
  if (typeof value !== "string" || !allowed.includes(value)) {
    throw validationError(`status must be one of: ${allowed.join(", ")}`);
  }
  return value as CivilianRecordStatus;
}

function parseRecordStatusQuery(
  value: unknown,
  recordType: CadRecordType
): CivilianRecordStatus | undefined {
  const status = optionalQueryString(value, "status", 20);
  if (status === undefined) return undefined;
  return parseRecordStatus(status, recordType);
}

function parseOptionalDate(value: unknown, field: string): Date | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    throw validationError(`${field} must be a valid date`);
  }
  return new Date(value);
}
