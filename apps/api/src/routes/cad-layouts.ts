import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@openten8/db";
import { cadCapabilities } from "@openten8/permissions";
import { cadSeedLayouts, type CadLayoutWindow, type CadWorkspaceLayout } from "@openten8/types";

import { getCommunityAccess } from "../lib/access";
import { requireRequestContext } from "../lib/context";
import { forbidden, notFound, validationError } from "../lib/errors";

interface LayoutParams {
  layoutId: string;
}

type LayoutRow = typeof schema.cadWorkspaceLayouts.$inferSelect;

const MAX_WINDOWS = 40;
const NAME_MAX = 60;

/** Shape a stored row into the client contract (ISO timestamps). */
function toLayout(row: LayoutRow): CadWorkspaceLayout {
  return {
    id: row.id,
    accountId: row.accountId,
    mode: row.mode,
    name: row.name,
    iconName: row.iconName,
    seedId: row.seedId ?? null,
    position: row.position,
    windows: row.windows,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

/** Validate one window: a surface key + a grid rectangle, with optional detached geometry. */
function parseWindow(raw: unknown): CadLayoutWindow {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw validationError("Each window must be a JSON object");
  }
  const value = raw as Record<string, unknown>;
  const surfaceKey = value.surfaceKey;
  if (typeof surfaceKey !== "string" || !surfaceKey || surfaceKey.length > 64) {
    throw validationError("window.surfaceKey must be a non-empty string");
  }
  const num = (key: string, min: number, max: number): number => {
    const n = value[key];
    if (typeof n !== "number" || !Number.isFinite(n)) {
      throw validationError(`window.${key} must be a finite number`);
    }
    return Math.round(Math.min(max, Math.max(min, n)));
  };
  const window: CadLayoutWindow = {
    surfaceKey,
    x: num("x", 0, 11),
    y: num("y", 0, 200),
    w: num("w", 1, 12),
    h: num("h", 1, 48)
  };
  if (value.state === "detached" || value.state === "tiled") {
    window.state = value.state;
  }
  if (value.detached && typeof value.detached === "object" && !Array.isArray(value.detached)) {
    const d = value.detached as Record<string, unknown>;
    const dnum = (key: string) => (typeof d[key] === "number" && Number.isFinite(d[key]) ? (d[key] as number) : 0);
    window.detached = { x: dnum("x"), y: dnum("y"), w: dnum("w"), h: dnum("h") };
  }
  if (value.settings && typeof value.settings === "object" && !Array.isArray(value.settings)) {
    window.settings = value.settings as Record<string, unknown>;
  }
  return window;
}

function parseWindows(raw: unknown): CadLayoutWindow[] {
  if (!Array.isArray(raw)) {
    throw validationError("windows must be an array");
  }
  if (raw.length > MAX_WINDOWS) {
    throw validationError(`A layout may hold at most ${MAX_WINDOWS} windows`);
  }
  return raw.map(parseWindow);
}

function parseName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name || name.length > NAME_MAX) {
    throw validationError(`Layout name must be 1–${NAME_MAX} characters`);
  }
  return name;
}

/**
 * Ensure every seed layout has a row for this member, then return the member's
 * layouts ordered for the layout bar. Seeds are inserted (never overwritten) so
 * a member always has the starter set and gains any newly-added seed, without
 * disturbing their existing order or edits.
 */
async function loadLayouts(accountId: string): Promise<CadWorkspaceLayout[]> {
  const existing = await db.query.cadWorkspaceLayouts.findMany({
    where: eq(schema.cadWorkspaceLayouts.accountId, accountId)
  });

  const present = new Set(existing.filter((row) => row.seedId).map((row) => row.seedId));
  const missing = cadSeedLayouts.filter((seed) => !present.has(seed.id));

  if (missing.length > 0) {
    const basePosition = existing.reduce((max, row) => Math.max(max, row.position), -1) + 1;
    await db
      .insert(schema.cadWorkspaceLayouts)
      .values(
        missing.map((seed, index) => ({
          accountId,
          mode: seed.mode,
          name: seed.name,
          iconName: seed.iconName,
          seedId: seed.id,
          position: basePosition + index,
          windows: seed.windows as CadLayoutWindow[]
        }))
      )
      // Concurrent first-loads can race; the owner+seed unique index makes the
      // duplicate insert a no-op rather than an error.
      .onConflictDoNothing();
  }

  const rows = await db.query.cadWorkspaceLayouts.findMany({
    where: eq(schema.cadWorkspaceLayouts.accountId, accountId),
    orderBy: [asc(schema.cadWorkspaceLayouts.position), asc(schema.cadWorkspaceLayouts.createdAt)]
  });
  return rows.map(toLayout);
}

async function requireOwnLayout(accountId: string, layoutId: string): Promise<LayoutRow> {
  const row = await db.query.cadWorkspaceLayouts.findFirst({
    where: and(
      eq(schema.cadWorkspaceLayouts.id, layoutId),
      eq(schema.cadWorkspaceLayouts.accountId, accountId)
    )
  });
  if (!row) throw notFound("Layout not found");
  return row;
}

/**
 * Per-user CAD workspace layouts (the grandMA3-style editable grid). Any member
 * with CAD access reads/writes their own layouts; there is no board-operator
 * gate — layouts are a personal workspace preference, not shared community state.
 */
export async function registerCadLayoutRoutes(app: FastifyInstance) {
  app.get(
    "/v1/cad/layouts",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      if (!cadCapabilities(access.subject).canAccess) throw forbidden();

      const layouts = await loadLayouts(context.account.id);
      return { layouts };
    }
  );

  app.post(
    "/v1/cad/layouts",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      if (!cadCapabilities(access.subject).canAccess) throw forbidden();

      const body = (request.body ?? {}) as { name?: unknown; iconName?: unknown; windows?: unknown; mode?: unknown };
      const name = parseName(body.name);
      const mode = body.mode === "dispatch" ? "dispatch" : "cad";
      const iconName =
        typeof body.iconName === "string" && body.iconName.trim() ? body.iconName.trim().slice(0, 40) : "layout-grid";
      const windows = body.windows === undefined ? [] : parseWindows(body.windows);

      const [last] = await db
        .select({ position: schema.cadWorkspaceLayouts.position })
        .from(schema.cadWorkspaceLayouts)
        .where(eq(schema.cadWorkspaceLayouts.accountId, context.account.id))
        .orderBy(desc(schema.cadWorkspaceLayouts.position))
        .limit(1);

      const [row] = await db
        .insert(schema.cadWorkspaceLayouts)
        .values({
          accountId: context.account.id,
          mode,
          name,
          iconName,
          seedId: null,
          position: (last?.position ?? -1) + 1,
          windows
        })
        .returning();

      return { layout: toLayout(row) };
    }
  );

  app.patch(
    "/v1/cad/layouts/:layoutId",
    async (request: FastifyRequest<{ Params: LayoutParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      if (!cadCapabilities(access.subject).canAccess) throw forbidden();

      const existing = await requireOwnLayout(context.account.id, request.params.layoutId);
      const body = (request.body ?? {}) as {
        name?: unknown;
        iconName?: unknown;
        windows?: unknown;
        reset?: unknown;
      };

      const patch: Partial<typeof schema.cadWorkspaceLayouts.$inferInsert> = { updatedAt: new Date() };

      // Reset a seed layout back to its shipped arrangement.
      if (body.reset === true) {
        if (!existing.seedId) throw validationError("Only seed layouts can be reset");
        const seed = cadSeedLayouts.find((s) => s.id === existing.seedId);
        if (!seed) throw validationError("Unknown seed layout");
        patch.windows = seed.windows as CadLayoutWindow[];
        patch.name = seed.name;
        patch.iconName = seed.iconName;
      } else {
        if (body.name !== undefined) patch.name = parseName(body.name);
        if (body.iconName !== undefined) {
          patch.iconName =
            typeof body.iconName === "string" && body.iconName.trim()
              ? body.iconName.trim().slice(0, 40)
              : "layout-grid";
        }
        if (body.windows !== undefined) patch.windows = parseWindows(body.windows);
      }

      const [row] = await db
        .update(schema.cadWorkspaceLayouts)
        .set(patch)
        .where(eq(schema.cadWorkspaceLayouts.id, existing.id))
        .returning();

      return { layout: toLayout(row) };
    }
  );

  app.delete(
    "/v1/cad/layouts/:layoutId",
    async (request: FastifyRequest<{ Params: LayoutParams }>) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      if (!cadCapabilities(access.subject).canAccess) throw forbidden();

      const existing = await requireOwnLayout(context.account.id, request.params.layoutId);
      // Seed layouts are the non-deletable starter set (reset instead).
      if (existing.seedId) throw validationError("Seed layouts can't be deleted — reset it instead");

      await db.delete(schema.cadWorkspaceLayouts).where(eq(schema.cadWorkspaceLayouts.id, existing.id));
      return { ok: true };
    }
  );

  app.post(
    "/v1/cad/layouts/reorder",
    async (request: FastifyRequest) => {
      const context = await requireRequestContext(request);
      const access = await getCommunityAccess(context);
      if (!cadCapabilities(access.subject).canAccess) throw forbidden();

      const body = (request.body ?? {}) as { order?: unknown };
      if (!Array.isArray(body.order) || body.order.some((id) => typeof id !== "string")) {
        throw validationError("order must be an array of layout ids");
      }
      const order = body.order as string[];

      const owned = await db.query.cadWorkspaceLayouts.findMany({
        where: eq(schema.cadWorkspaceLayouts.accountId, context.account.id),
        columns: { id: true }
      });
      const ownedIds = new Set(owned.map((row) => row.id));

      await Promise.all(
        order
          .filter((id) => ownedIds.has(id))
          .map((id, index) =>
            db
              .update(schema.cadWorkspaceLayouts)
              .set({ position: index, updatedAt: new Date() })
              .where(eq(schema.cadWorkspaceLayouts.id, id))
          )
      );

      const layouts = await loadLayouts(context.account.id);
      return { layouts };
    }
  );
}
