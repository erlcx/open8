import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@open8/db";
import { cadCapabilities, hasCommunityPermission } from "@open8/permissions";
import { builtInUnitStatuses, cadModuleCatalog } from "@open8/types";
import type { CadFireEmsConfig, CadHistoryConfig, CadLists, CadMapConfig, CadModule } from "@open8/types";

import { getCommunityAccess } from "../lib/access";
import { resolveCadAccess } from "../lib/cad-access";
import { offeredOptions, parseOptionList } from "../lib/cad-options";
import {
  isCadModule,
  loadCadSettings,
  normalizeMap,
  updateCadFireEmsAndHistory,
  updateCadLists,
  updateCadMap,
  updateCadModules
} from "../lib/cad-settings";
import { requireRequestContext } from "../lib/context";
import { writeAudit } from "../lib/audit";
import { runGameCommand } from "../lib/game-integration";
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

      const settings = await loadCadSettings();
      return { settings, catalog: cadModuleCatalog };
    }
  );

  /**
   * Update any part of the CAD settings: modules, live map, Fire/EMS, history or lists.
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
      const hasModules = body.modules !== undefined;
      const hasMap = body.map !== undefined;
      const hasFireEms = body.fireEms !== undefined;
      const hasHistory = body.history !== undefined;
      const hasLists =
        body.unitStatuses !== undefined ||
        body.callPriorities !== undefined ||
        body.incidentTypes !== undefined;
      if (!hasModules && !hasMap && !hasFireEms && !hasHistory && !hasLists) {
        throw validationError("Provide at least one setting to update");
      }

      const previous = await loadCadSettings();
      const auditMetadata: Record<string, unknown> = {};

      let modules = previous.modules;
      if (hasModules) {
        const changes = parseModuleChanges(body.modules);
        if (Object.keys(changes).length === 0) {
          throw validationError("At least one module setting must be provided");
        }
        modules = await updateCadModules(changes);
        const changedModules = (Object.keys(changes) as CadModule[]).filter(
          (key) => previous.modules[key] !== modules[key]
        );
        if (changedModules.length > 0) {
          auditMetadata.changedModules = changedModules;
          auditMetadata.modules = Object.fromEntries(
            changedModules.map((key) => [key, modules[key]])
          );
        }
      }

      let map = previous.map;
      if (hasMap) {
        map = await updateCadMap(parseMapConfig(body.map));
        auditMetadata.map = map;
      }

      let fireEms = previous.fireEms;
      let history = previous.history;
      if (hasFireEms || hasHistory) {
        const result = await updateCadFireEmsAndHistory({
          fireEms: hasFireEms ? parseFireEmsConfig(body.fireEms) : undefined,
          history: hasHistory ? parseHistoryConfig(body.history) : undefined
        });
        fireEms = result.fireEms;
        history = result.history;
        if (hasFireEms) auditMetadata.fireEms = fireEms;
        if (hasHistory) auditMetadata.history = history;
      }

      const { unitStatuses, callPriorities, incidentTypes } = previous;
      const lists: Partial<CadLists> = {};
      if (body.unitStatuses !== undefined) {
        lists.unitStatuses = parseOptionList(body.unitStatuses, "unitStatuses", unitStatuses, {
          builtIn: builtInUnitStatuses
        });
        auditMetadata.unitStatuses = offeredOptions(lists.unitStatuses);
      }
      if (body.callPriorities !== undefined) {
        lists.callPriorities = parseOptionList(
          body.callPriorities,
          "callPriorities",
          callPriorities,
          { hasDefault: true }
        );
        auditMetadata.callPriorities = offeredOptions(lists.callPriorities);
      }
      if (body.incidentTypes !== undefined) {
        lists.incidentTypes = parseOptionList(body.incidentTypes, "incidentTypes", incidentTypes);
        auditMetadata.incidentTypes = offeredOptions(lists.incidentTypes);
      }
      if (hasLists) await updateCadLists(lists);

      if (Object.keys(auditMetadata).length > 0) {
        await db.insert(schema.auditLogs).values({
          actorAccountId: context.account.id,
          area: "cad",
          action: "cad.settings_changed",
          objectType: "cad_settings",
          objectId: null,
          metadata: auditMetadata
        });
        broadcastCadAccessChanged("cad.settings_changed");
        await recheckCadSubscribers();
      }

      return {
        settings: {
          modules,
          map,
          fireEms,
          history,
          unitStatuses,
          callPriorities,
          incidentTypes,
          ...lists
        }
      };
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
          throw blocked(result.error || "The stored server key was rejected — reconnect the game server.");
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
