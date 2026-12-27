import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { db, schema } from "@open8/db";
import type { PermissionKey } from "@open8/permissions";
import { internalSecret } from "@open8/service-config";
import { eq } from "drizzle-orm";

import { startApi, type TestApi } from "./harness";

const { cadCalls, cadUnits, gameConnections, panicAlerts } = schema;

const members: Record<string, PermissionKey[]> = {
  adam: ["cad.access", "cad.units.manage", "cad.calls.self"],
  eve: ["cad.access", "cad.units.manage", "cad.calls.self"],
  dispatcher: ["cad.access", "cad.dispatch"],
  visitor: ["cad.access"]
};

let api: TestApi;
let connectionId: string;

beforeAll(async () => {
  api = await startApi();
  await api.signUp("owner");
  await api.must("owner", "POST", "/v1/community", { name: "Test County", accessMode: "public" });
  for (const [name, permissions] of Object.entries(members)) {
    await api.signUp(name);
    const { member } = await api.must(name, "POST", "/v1/join");
    const { rank } = await api.must("owner", "POST", "/v1/ranks", { name, permissions });
    await api.must("owner", "POST", `/v1/ranks/${rank.id}/members/${member.id}`);
  }
  const [connection] = await db
    .insert(gameConnections)
    .values({ provider: "erlc", status: "connected" })
    .returning();
  connectionId = connection.id;
});

afterAll(() => api?.stop());

beforeEach(async () => {
  await db.delete(panicAlerts);
  await db.delete(cadUnits);
  await db.delete(cadCalls);
});

/** What the game is told to say back. */
async function type(name: string, text: string, place?: object) {
  const response = await api.app.inject({
    method: "POST",
    url: `/internal/integrations/connections/${connectionId}/event`,
    headers: { "x-internal-secret": internalSecret },
    payload: { command: { robloxId: `roblox-${name}`, text, place } }
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json().reply as string | null;
}

it("starts a traffic stop with the officer on it", async () => {
  await api.must("adam", "POST", "/v1/cad/units", {});
  expect(await type("adam", ";ts lkd-402 no lights", { postal: "218", street: "Park Street" })).toBe(
    null
  );

  const [call] = await db.query.cadCalls.findMany();
  expect(call).toMatchObject({
    type: "Traffic stop",
    description: "no lights",
    plate: "LKD-402",
    postal: "218",
    location: "Park Street",
    status: "assigned"
  });
  const [unit] = await db.query.cadUnits.findMany();
  expect(unit.assignedCallId).toBe(call.id);
});

it("starts one for a dispatcher too, as their own unit", async () => {
  expect(await type("dispatcher", ";ts LKD402")).toMatch(/on duty/i);
  expect(await db.query.cadCalls.findMany()).toHaveLength(0);
});

it("says why when it can't", async () => {
  expect(await type("eve", ";ts LKD402")).toMatch(/on duty/i);
  expect(await type("adam", ";panic")).toMatch(/on duty/i);
  expect(await type("visitor", ";ts LKD402")).toBeTruthy();
  expect(await db.query.cadCalls.findMany()).toHaveLength(0);
});

it("does it once when it comes again right away, but not after a refusal", async () => {
  expect(await type("eve", ";ts LKD402")).toMatch(/on duty/i);
  await api.must("eve", "POST", "/v1/cad/units", {});
  await Promise.all([type("eve", ";ts LKD402"), type("eve", ";ts LKD402")]);
  expect(await type("eve", ";ts AAA111")).toBe(null);
  expect(await db.query.cadCalls.findMany()).toHaveLength(1);
  // A panic isn't held up by it.
  await Promise.all([type("eve", ";panic"), type("eve", ";panic")]);
  expect(await db.query.panicAlerts.findMany()).toHaveLength(1);
});

it("raises one panic when it's asked for twice at once", async () => {
  await api.must("adam", "POST", "/v1/cad/units", {});
  await Promise.all([1, 2, 3].map(() => api.must("adam", "POST", "/v1/panic")));
  expect(await db.query.panicAlerts.findMany()).toHaveLength(1);
});

it("raises a panic", async () => {
  await api.must("adam", "POST", "/v1/cad/units", {});
  expect(await type("adam", ";PANIC")).toBe(null);
  expect(await db.query.panicAlerts.findMany()).toHaveLength(1);
});

it("answers a test, and leaves strangers and other bots' commands alone", async () => {
  expect(await type("adam", ";test")).toMatch(/can read/);
  expect(await type("stranger", ";test")).toBe(null);
  expect(await type("adam", ";shift start")).toBe(null);
  const connection = await db.query.gameConnections.findFirst({
    where: eq(gameConnections.id, connectionId)
  });
  expect(connection?.lastCommandAt).toBeTruthy();
});
