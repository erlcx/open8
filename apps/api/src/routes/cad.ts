import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { cadCapabilities, hasCommunityPermission } from "@open8/permissions";
import { builtInUnitStatuses, cadModuleCatalog } from "@open8/types";
import type { CadFireEmsConfig, CadHistoryConfig, CadMapConfig, CadModule } from "@open8/types";

import { getCommunityAccess } from "../lib/access";
import { resolveCadAccess } from "../lib/cad-access";
import { offeredOptions, parseOptionList } from "../lib/cad-options";
import {
  isCadModule,
  loadCadSettings,
  loadErlcMap,
  lockCadSettings,
  normalizeMap,
  saveCadSettings,
  type CadSettingsChanges
} from "../lib/cad-settings";
import { requireRequestContext } from "../lib/context";
import { writeAudit } from "../lib/audit";
import { loadLiveState, runGameCommand } from "../lib/game-integration";
import { blocked, forbidden, rateLimited, validationError } from "../lib/errors";
import { loadCadSnapshotFor } from "./cad-dispatch";
import { broadcastCadAccessChanged, recheckCadSubscribers } from "../lib/cad-realtime";

interface CadSettingsBody {
  modules?: unknown;
  map?: unknown;
  fireEms?: unknown;
  history?: unknown;
  unitStatuses?: unknown;
  callPriorities?: unknown;
  incidentTypes?: unknown;
}

export async function registerCadRoutes(app: FastifyInstance) {
  /**
   * The caller's CAD access in a community: capabilities derived from their
   * ranks/permissions, the modules the community runs, and their active
   * departments. Drives the CAD shell ("show only the tools the member
   * may use").
   *
   * Suspended/removed/banned memberships are rejected by `getCommunityAccess`'s
   * community gate before reaching here; an active member without `cad.access`
   * gets a real `canAccess:false` payload for the CAD's no-access state.
   */
  app.get(
    "/v1/cad/access",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      return { cad: await resolveCadAccess(access) };
    }
  );

  /**
   * Batched CAD workspace bootstrap: access gating/config plus the initial
   * authoritative dispatch state. After this, the workspace stays fresh through
   * the CAD realtime websocket instead of polling the dispatch endpoints.
   */
  app.get(
    "/v1/cad/bootstrap",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      const cad = await resolveCadAccess(access);
      const dispatch = cad.canAccess ? await loadCadSnapshotFor(cad) : null;

      return { cad, dispatch };
    }
  );

  /**
   * The community's CAD module configuration (which tools are enabled), plus the
   * module catalog for the editor. Manage-gated — this is the staff config screen,
   * not the per-member CAD surface (that reads modules from `.../cad/access`).
   */
  app.get(
    "/v1/cad/settings",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cad.settings.manage")) {
        throw forbidden();
      }

      const [settings, erlcMap] = await Promise.all([loadCadSettings(), loadErlcMap()]);
      return { settings, catalog: cadModuleCatalog, erlcMap };
    }
  );

  /**
   * Who is where in the game, to check the map's edges against the postals. For whoever may
   * change the map, whether or not they use the CAD.
   */
  app.get(
    "/v1/cad/settings/players",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cad.settings.manage")) {
        throw forbidden();
      }

      const state = await loadLiveState().catch((err: unknown) => {
        request.log.warn({ err }, "couldn't load the live state");
        return undefined;
      });
      return {
        game: state === undefined ? "unreachable" : state ? "connected" : "none",
        players: (state?.players ?? []).flatMap(({ robloxId, name, location }) =>
          location
            ? [{ robloxId, name, x: location.x, z: location.z, postal: location.postal ?? null }]
            : []
        )
      };
    }
  );

  /**
   * Update any part of the CAD settings: modules, live map, Fire/EMS, history or lists.
   * Everything in the request is saved together, or nothing is.
   * Audited as `cad.settings_changed`.
   */
  app.patch(
    "/v1/cad/settings",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!hasCommunityPermission(access.subject, "cad.settings.manage")) {
        throw forbidden();
      }

      const body = (request.body ?? {}) as CadSettingsBody;
      const changes: CadSettingsChanges = {
        ...(body.map !== undefined && { map: parseMapConfig(body.map) }),
        ...(body.fireEms !== undefined && { fireEms: parseFireEmsConfig(body.fireEms) }),
        ...(body.history !== undefined && { history: parseHistoryConfig(body.history) })
      };
      const switched = body.modules === undefined ? null : parseModuleChanges(body.modules);
      if (switched && Object.keys(switched).length === 0) {
        throw validationError("At least one module setting must be provided");
      }

      // All of it is saved, or none of it.
      const { settings, changed } = await db.transaction(async (tx) => {
        const previous = await lockCadSettings(tx);

        if (body.unitStatuses !== undefined) {
          changes.unitStatuses = parseOptionList(
            body.unitStatuses,
            "unitStatuses",
            previous.unitStatuses,
            { builtIn: builtInUnitStatuses }
          );
        }
        if (body.callPriorities !== undefined) {
          changes.callPriorities = parseOptionList(
            body.callPriorities,
            "callPriorities",
            previous.callPriorities,
            { hasDefault: true }
          );
        }
        if (body.incidentTypes !== undefined) {
          changes.incidentTypes = parseOptionList(
            body.incidentTypes,
            "incidentTypes",
            previous.incidentTypes
          );
        }
        if (!switched && Object.keys(changes).length === 0) {
          throw validationError("Provide at least one setting to update");
        }

        const { unitStatuses, callPriorities, incidentTypes, ...rest } = changes;
        const auditMetadata: Record<string, unknown> = {
          ...rest,
          ...(unitStatuses && { unitStatuses: offeredOptions(unitStatuses) }),
          ...(callPriorities && { callPriorities: offeredOptions(callPriorities) }),
          ...(incidentTypes && { incidentTypes: offeredOptions(incidentTypes) })
        };
        if (switched) {
          changes.modules = { ...previous.modules, ...switched };
          const flipped = Object.entries(switched).filter(
            ([key, on]) => previous.modules[key as CadModule] !== on
          );
          if (flipped.length > 0) auditMetadata.modules = Object.fromEntries(flipped);
        }

        const settings = await saveCadSettings(tx, changes);
        const changed = Object.keys(auditMetadata).length > 0;
        if (changed) {
          await writeAudit(tx, {
            actorAccountId: context.account.id,
            area: "cad",
            action: "cad.settings_changed",
            objectType: "cad_settings",
            objectId: null,
            metadata: auditMetadata
          });
        }
        return { settings, changed };
      });

      if (changed) {
        broadcastCadAccessChanged("cad.settings_changed");
        await recheckCadSubscribers();
      }

      return { settings };
    }
  );

  /**
   * Run an in-game command on the community's connected game server. Gated on the
   * CAD command capability (`cad.command`; owner implicit). The integrations
   * service holds the key and runs the command; we audit it (actor + community +
   * command string) and surface clear errors (rate limit, rejected key, offline).
   */
  app.post(
    "/v1/cad/command",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);

      if (!cadCapabilities(access.subject).canRunCommands) {
        throw forbidden();
      }

      const body = (request.body ?? {}) as { command?: unknown };
      const command = typeof body.command === "string" ? body.command.trim() : "";
      if (!command) {
        throw validationError("command is required");
      }

      const connection = await db.query.gameConnections.findFirst({
        where: and(
          eq(schema.gameConnections.provider, "erlc"),
          isNull(schema.gameConnections.archivedAt)
        )
      });
      if (!connection || connection.status === "disconnected" || !connection.credentials) {
        throw blocked("No game server is connected for this community.");
      }

      let result;
      try {
        result = await runGameCommand(command, connection.credentials);
      } catch (err) {
        request.log.error({ err }, "integrations command call failed");
        throw blocked("Couldn't reach the integration service. Try again shortly.");
      }

      if (!result.ok) {
        if (result.status === 429) {
          throw rateLimited("The game server is rate limiting commands. Try again shortly.");
        }
        if (result.status === 401 || result.status === 403) {
          throw blocked(result.error || "The stored server key was rejected. Reconnect the game server.");
        }
        throw blocked(result.error || "The command could not be run (the server may be offline).");
      }

      await writeAudit(db, {
        actorAccountId: context.account.id,
        area: "integration",
        action: "integration.command_ran",
        objectType: "game_connection",
        objectId: connection.id,
        metadata: { command }
      });

      return { ok: true };
    }
  );
}

/** Validate the module patch: `{ [module]: boolean }` for the modules being changed. */
function parseModuleChanges(raw: unknown): Partial<Record<CadModule, boolean>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw validationError("modules must be an object of module → boolean");
  }

  const changes: Partial<Record<CadModule, boolean>> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!isCadModule(key)) {
      throw validationError(`Unknown CAD module: ${key}`);
    }
    if (typeof value !== "boolean") {
      throw validationError(`Module "${key}" must be true or false`);
    }
    changes[key] = value;
  }

  return changes;
}

/** Validate the live-map config: ER:LC platform default or a custom image + calibration. */
function parseMapConfig(raw: unknown): CadMapConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw validationError("map must be a JSON object");
  }

  const value = raw as { source?: unknown; imageUrl?: unknown; calibration?: unknown };

  let source: CadMapConfig["source"] | null = null;
  if (value.source !== undefined) {
    if (value.source !== "erlc_default" && value.source !== "custom") {
      throw validationError("map.source must be erlc_default or custom");
    }
    source = value.source;
  }

  let imageUrl: string | null = null;
  if (value.imageUrl !== undefined && value.imageUrl !== null) {
    if (typeof value.imageUrl !== "string" || value.imageUrl.length > 2048) {
      throw validationError("map.imageUrl must be a string URL");
    }
    imageUrl = value.imageUrl;
  }

  let calibration: CadMapConfig["calibration"] = null;
  if (value.calibration !== undefined && value.calibration !== null) {
    const cal = value.calibration as Record<string, unknown>;
    const keys = ["worldMinX", "worldMaxX", "worldMinZ", "worldMaxZ"] as const;
    const numbers = {} as Record<(typeof keys)[number], number>;
    for (const key of keys) {
      const n = cal[key];
      if (typeof n !== "number" || !Number.isFinite(n)) {
        throw validationError(`map.calibration.${key} must be a finite number`);
      }
      numbers[key] = n;
    }
    if (numbers.worldMinX === numbers.worldMaxX || numbers.worldMinZ === numbers.worldMaxZ) {
      throw validationError("map.calibration extents must span a non-zero range");
    }
    calibration = numbers;
  }

  return normalizeMap({ source: source ?? (imageUrl ? "custom" : "erlc_default"), imageUrl, calibration });
}

/** Validate the Fire/EMS config: a single `patientCareNotes` toggle. */
function parseFireEmsConfig(raw: unknown): CadFireEmsConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw validationError("fireEms must be a JSON object");
  }
  const value = raw as { patientCareNotes?: unknown };
  if (typeof value.patientCareNotes !== "boolean") {
    throw validationError("fireEms.patientCareNotes must be true or false");
  }
  return { patientCareNotes: value.patientCareNotes };
}

/** Validate the history config: `retentionDays` is a positive integer or null (no owner limit). */
function parseHistoryConfig(raw: unknown): CadHistoryConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw validationError("history must be a JSON object");
  }
  const value = raw as { retentionDays?: unknown };
  if (value.retentionDays === null || value.retentionDays === undefined) {
    return { retentionDays: null };
  }
  if (
    typeof value.retentionDays !== "number" ||
    !Number.isInteger(value.retentionDays) ||
    value.retentionDays < 1 ||
    value.retentionDays > 3650
  ) {
    throw validationError("history.retentionDays must be a whole number of days (1–3650) or null");
  }
  return { retentionDays: value.retentionDays };
}
