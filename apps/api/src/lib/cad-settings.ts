import { eq } from "drizzle-orm";
import { db, schema } from "@open8/db";
import {
  cadModules,
  defaultCadLists,
  type CadFireEmsConfig,
  type CadHistoryConfig,
  type CadLists,
  type CadMapConfig,
  type CadMapCalibration,
  type CadModule
} from "@open8/types";

const DEFAULT_ERLC_MAP_ASSET_ID = "erlc-map-fall";

/** Whether a string is a known CAD module key. */
export function isCadModule(value: string): value is CadModule {
  return (cadModules as readonly string[]).includes(value);
}

/** A community's resolved CAD settings: modules, live-map, Fire/EMS, and history config. */
export interface CadSettings extends CadLists {
  modules: Record<CadModule, boolean>;
  map: CadMapConfig;
  fireEms: CadFireEmsConfig;
  history: CadHistoryConfig;
}

/**
 * Normalize the stored live-map config (null/absent ⇒ ER:LC platform default).
 * A calibration is kept for either source: on the ER:LC map it is an *override*
 * of the platform extents, which matters because ER:LC doesn't publish the world
 * extents of its map — the platform value is our best measurement, and a
 * community that finds it off has to be able to correct it themselves.
 */
export function normalizeMap(stored: CadMapConfig | null | undefined): CadMapConfig {
  const source = stored?.source ?? (stored?.imageUrl ? "custom" : "erlc_default");
  return {
    source,
    imageUrl: source === "custom" ? stored?.imageUrl ?? null : null,
    calibration: stored?.calibration ?? null
  };
}

/** Resolve the platform-maintained ER:LC map asset for client-facing CAD config. */
async function resolveMap(stored: CadMapConfig | null | undefined): Promise<CadMapConfig> {
  const map = normalizeMap(stored);
  if (map.source !== "erlc_default") return { ...map, calibrationSource: "community" };

  const asset = await db.query.platformImageAssets.findFirst({
    where: eq(schema.platformImageAssets.id, DEFAULT_ERLC_MAP_ASSET_ID)
  });

  return {
    source: "erlc_default",
    imageUrl: asset?.url ?? null,
    calibration: map.calibration ?? parseCalibration(asset?.metadata?.mapCalibration),
    calibrationSource: map.calibration ? "community" : "platform"
  };
}

function parseCalibration(value: unknown): CadMapCalibration | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const raw = value as Record<keyof CadMapCalibration, unknown>;
  const calibration = {
    worldMinX: raw.worldMinX,
    worldMaxX: raw.worldMaxX,
    worldMinZ: raw.worldMinZ,
    worldMaxZ: raw.worldMaxZ
  };

  if (
    typeof calibration.worldMinX !== "number" ||
    typeof calibration.worldMaxX !== "number" ||
    typeof calibration.worldMinZ !== "number" ||
    typeof calibration.worldMaxZ !== "number" ||
    !Number.isFinite(calibration.worldMinX) ||
    !Number.isFinite(calibration.worldMaxX) ||
    !Number.isFinite(calibration.worldMinZ) ||
    !Number.isFinite(calibration.worldMaxZ) ||
    calibration.worldMinX === calibration.worldMaxX ||
    calibration.worldMinZ === calibration.worldMaxZ
  ) {
    return null;
  }

  return calibration as CadMapCalibration;
}

/** Normalize the stored Fire/EMS config (patient care notes default OFF — opt-in). */
export function normalizeFireEms(stored: CadFireEmsConfig | null | undefined): CadFireEmsConfig {
  return { patientCareNotes: stored?.patientCareNotes ?? false };
}

/** Normalize the stored history config (no owner-set retention limit by default). */
export function normalizeHistory(stored: CadHistoryConfig | null | undefined): CadHistoryConfig {
  return { retentionDays: stored?.retentionDays ?? null };
}

/**
 * A community's CAD module enablement as a complete map (every known module → on/off).
 * A missing stored key defaults to enabled, so an unconfigured community runs the full
 * CAD; an admin opts modules *out*.
 */
export function normalizeModules(stored: Record<string, boolean> | null | undefined): Record<CadModule, boolean> {
  const result = {} as Record<CadModule, boolean>;
  for (const key of cadModules) {
    result[key] = stored?.[key] ?? true;
  }
  return result;
}

/** Just the modules, for route guards. */
export async function loadCadModules(): Promise<Record<CadModule, boolean>> {
  return normalizeModules((await db.query.cadSettings.findFirst())?.modules);
}

/** Load and normalize a community's full CAD settings (modules, map, Fire/EMS, history). */
export async function loadCadSettings(): Promise<CadSettings> {
  const row = await db.query.cadSettings.findFirst();
  return {
    modules: normalizeModules(row?.modules),
    map: await resolveMap(row?.map),
    fireEms: normalizeFireEms(row?.fireEms),
    history: normalizeHistory(row?.history),
    ...normalizeLists(row)
  };
}

function normalizeLists(row: typeof schema.cadSettings.$inferSelect | undefined): CadLists {
  return {
    unitStatuses: row?.unitStatuses ?? defaultCadLists.unitStatuses,
    callPriorities: row?.callPriorities ?? defaultCadLists.callPriorities,
    incidentTypes: row?.incidentTypes ?? defaultCadLists.incidentTypes
  };
}

/** Just the lists admins edit, for code that has no use for the rest of the settings. */
export async function loadCadLists(): Promise<CadLists> {
  return normalizeLists(await db.query.cadSettings.findFirst());
}

/** Store edited CAD lists. Caller handles validation and auditing. */
export async function updateCadLists(lists: Partial<CadLists>): Promise<void> {
  await db
    .insert(schema.cadSettings)
    .values(lists)
    .onConflictDoUpdate({
      target: schema.cadSettings.id,
      set: { ...lists, updatedAt: new Date() }
    });
}

/**
 * Upsert a community's Fire/EMS and/or history config (partial). Returns the
 * normalized values after the write. Caller handles auditing.
 */
export async function updateCadFireEmsAndHistory(
  changes: { fireEms?: CadFireEmsConfig; history?: CadHistoryConfig }
): Promise<{ fireEms: CadFireEmsConfig; history: CadHistoryConfig }> {
  const existing = await db.query.cadSettings.findFirst();

  const fireEms = changes.fireEms ?? normalizeFireEms(existing?.fireEms);
  const history = changes.history ?? normalizeHistory(existing?.history);

  if (existing) {
    await db
      .update(schema.cadSettings)
      .set({
        ...(changes.fireEms ? { fireEms } : {}),
        ...(changes.history ? { history } : {}),
        updatedAt: new Date()
      })
      .where(eq(schema.cadSettings.id, existing.id));
  } else {
    await db.insert(schema.cadSettings).values({ fireEms, history });
  }

  return { fireEms: normalizeFireEms(fireEms), history: normalizeHistory(history) };
}

/**
 * Upsert a community's live-map config. Returns the normalized map after the write.
 * Caller handles auditing.
 */
export async function updateCadMap(map: CadMapConfig): Promise<CadMapConfig> {
  const existing = await db.query.cadSettings.findFirst();

  if (existing) {
    await db
      .update(schema.cadSettings)
      .set({ map, updatedAt: new Date() })
      .where(eq(schema.cadSettings.id, existing.id));
  } else {
    await db.insert(schema.cadSettings).values({ map });
  }

  return resolveMap(map);
}

/**
 * Upsert a community's CAD module settings, merging the given partial map onto what's
 * stored. Returns the full normalized map after the write. Caller handles auditing.
 */
export async function updateCadModules(
  changes: Partial<Record<CadModule, boolean>>
): Promise<Record<CadModule, boolean>> {
  const existing = await db.query.cadSettings.findFirst();

  const merged = { ...(existing?.modules ?? {}), ...changes };

  if (existing) {
    await db
      .update(schema.cadSettings)
      .set({ modules: merged, updatedAt: new Date() })
      .where(eq(schema.cadSettings.id, existing.id));
  } else {
    await db.insert(schema.cadSettings).values({ modules: merged });
  }

  return normalizeModules(merged);
}
