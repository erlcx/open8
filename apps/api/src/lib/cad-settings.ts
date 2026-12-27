import { eq } from "drizzle-orm";
import { db, schema, type DbExecutor } from "@open8/db";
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

const DEFAULT_ERLC_MAP_ASSET_ID = "erlc-map";

export type ErlcMap = Pick<CadMapConfig, "imageUrl" | "calibration">;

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

/** The ER:LC map that comes with Open8, and where its edges are in the game. */
export async function loadErlcMap(tx: DbExecutor = db): Promise<ErlcMap> {
  const asset = await tx.query.platformImageAssets.findFirst({
    where: eq(schema.platformImageAssets.id, DEFAULT_ERLC_MAP_ASSET_ID)
  });
  return {
    imageUrl: asset?.url ?? null,
    calibration: parseCalibration(asset?.metadata?.mapCalibration)
  };
}

/**
 * The map as the apps need it. A community's own picture without edges of its own covers
 * the same area as the ER:LC map.
 */
async function resolveMap(tx: DbExecutor, stored: CadMapConfig | null | undefined): Promise<CadMapConfig> {
  const map = normalizeMap(stored);
  const erlc = await loadErlcMap(tx);
  return {
    source: map.source,
    imageUrl: map.source === "custom" ? map.imageUrl : erlc.imageUrl,
    calibration: map.calibration ?? erlc.calibration,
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
export async function loadCadSettings(tx: DbExecutor = db): Promise<CadSettings> {
  const row = await tx.query.cadSettings.findFirst();
  return {
    modules: normalizeModules(row?.modules),
    map: await resolveMap(tx, row?.map),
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

/** The settings, locked until `tx` ends, so two people saving at once don't undo each other. */
export async function lockCadSettings(tx: DbExecutor): Promise<CadSettings> {
  await tx.insert(schema.cadSettings).values({}).onConflictDoNothing();
  await tx.select({ id: schema.cadSettings.id }).from(schema.cadSettings).for("update");
  return loadCadSettings(tx);
}

export type CadSettingsChanges = Partial<CadSettings>;

/** Store every change in one write. Call `lockCadSettings` first; validation and auditing are the caller's. */
export async function saveCadSettings(
  tx: DbExecutor,
  changes: CadSettingsChanges
): Promise<CadSettings> {
  await tx.update(schema.cadSettings).set({ ...changes, updatedAt: new Date() });
  return loadCadSettings(tx);
}
