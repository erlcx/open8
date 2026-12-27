import { internalSecret } from "@open8/service-config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startApi, type TestApi } from "./harness";
import { createWorld } from "./world";

const GUILD_ID = "900000000000000001";
const OFFICER_DISCORD_ID = "900000000000000002";

interface Option {
  key?: string;
  label: string;
  color: string;
  removed?: boolean;
  isDefault?: boolean;
}

let api: TestApi;

beforeAll(async () => {
  api = await startApi();
  await createWorld(api);
  const { db, schema } = await import("@open8/db");
  await db.insert(schema.discordConnections).values({ guildId: GUILD_ID });
  await db
    .update(schema.platformAccounts)
    .set({ discordUserId: OFFICER_DISCORD_ID })
    .where(eq(schema.platformAccounts.displayName, "officer"));
});

afterAll(() => api?.stop());

const settings = async () => (await api.must("owner", "GET", "/v1/cad/settings")).settings;

const offered = (options: Option[]) =>
  options.filter(({ removed }) => !removed);

const save = (list: string, options: unknown) =>
  api.call("owner", "PATCH", "/v1/cad/settings", { [list]: options });

/** Save the list after `change` edits the entries still offered, and return what's stored. */
async function edit(list: string, change: (options: Option[]) => Option[]): Promise<Option[]> {
  const { status, body } = await save(list, change(offered((await settings())[list])));
  expect(status, JSON.stringify(body)).toBe(200);
  return body.settings[list];
}

const without = (key: string) => (options: Option[]) => options.filter((o) => o.key !== key);

const bot = async (path: string, payload: object) => {
  const response = await api.app.inject({
    method: "POST",
    url: `/internal/discord/${path}`,
    headers: { "x-internal-secret": internalSecret },
    payload: { guildId: GUILD_ID, actorDiscordUserId: OFFICER_DISCORD_ID, ...payload }
  });
  return { status: response.statusCode, body: response.json() };
};

describe("unit statuses", () => {
  const setStatus = (unitId: string, status: string) =>
    api.call("officer", "PATCH", `/v1/cad/units/${unitId}/status`, { status });
  const goOnDuty = async () =>
    (await api.must("officer", "POST", "/v1/cad/units", {})).unit.id as string;
  const goOffDuty = (unitId: string) =>
    api.must("officer", "POST", `/v1/cad/units/${unitId}/off-duty`);

  it("can only be edited by people who manage the CAD settings", async () => {
    const { unitStatuses } = await settings();
    const body = { unitStatuses: offered(unitStatuses) };
    for (const user of ["auditor", "lead", "officer", "member"]) {
      expect((await api.call(user, "PATCH", "/v1/cad/settings", body)).status, user).toBe(403);
    }
    expect((await api.call("admin", "PATCH", "/v1/cad/settings", body)).status).toBe(200);
  });

  it("stores the edited list, tells the CAD and records it", async () => {
    const stored = await edit("unitStatuses", (options) => [
      { label: "At hospital", color: "destructive" },
      ...options.map((o) => (o.key === "available" ? { ...o, label: "10-8" } : o))
    ]);
    expect(stored[0]).toEqual({ key: "at_hospital", label: "At hospital", color: "destructive" });
    expect(stored[1]).toEqual({ key: "available", label: "10-8", color: "success" });

    const { cad } = await api.must("officer", "GET", "/v1/cad/bootstrap");
    expect(cad.unitStatuses).toEqual(stored);

    const { entries } = await api.must("owner", "GET", "/v1/audit-logs?area=cad");
    expect(entries[0]).toMatchObject({
      action: "cad.settings_changed",
      metadata: { unitStatuses: stored }
    });
  });

  it("keeps a removed status on units that have it, but stops offering it", async () => {
    const unitId = await goOnDuty();
    expect((await setStatus(unitId, "at_hospital")).status).toBe(200);

    const stored = await edit("unitStatuses", without("at_hospital"));
    expect(stored.at(-1)).toEqual({
      key: "at_hospital",
      label: "At hospital",
      color: "destructive",
      removed: true
    });
    const { units } = await api.must("officer", "GET", "/v1/cad/units");
    expect(units[0].status).toBe("at_hospital");

    expect((await setStatus(unitId, "busy")).status).toBe(200);
    expect((await setStatus(unitId, "at_hospital")).status).toBe(400);

    // Adding it back reuses the key.
    const restored = await edit("unitStatuses", (options) => [
      ...options,
      { label: "at hospital", color: "info" }
    ]);
    expect(restored.at(-1)).toEqual({ key: "at_hospital", label: "at hospital", color: "info" });
    await goOffDuty(unitId);
  });

  it("won't remove the statuses the CAD sets itself, and off duty isn't a choice", async () => {
    for (const key of ["available", "en_route", "off_duty"]) {
      const list = without(key)(offered((await settings()).unitStatuses));
      expect((await save("unitStatuses", list)).status, key).toBe(400);
    }
    const unitId = await goOnDuty();
    expect((await setStatus(unitId, "off_duty")).status).toBe(400);
    await goOffDuty(unitId);
  });

  it("refuses lists that make no sense", async () => {
    const list = offered((await settings()).unitStatuses);
    const extra = (option: object) => [...list, option];
    const bad: Record<string, unknown> = {
      "not a list": {},
      empty: [],
      "blank name": extra({ label: " ", color: "info" }),
      "long name": extra({ label: "x".repeat(41), color: "info" }),
      "unknown colour": extra({ label: "New", color: "pink" }),
      "unknown key": extra({ key: "nope", label: "New", color: "info" }),
      "same name twice": extra({ label: "BUSY", color: "info" }),
      "same key twice": extra({ ...list[0], label: "New" }),
      "too many": [...list, ...Array.from({ length: 20 }, (_, i) => ({ label: `S${i}`, color: "info" }))]
    };
    for (const [name, options] of Object.entries(bad)) {
      expect((await save("unitStatuses", options)).status, name).toBe(400);
    }
    expect(offered((await settings()).unitStatuses)).toEqual(list);
  });

  it("reaches the Discord bot", async () => {
    expect((await bot("commands/duty-on", {})).body.statusName).toBe("10-8");

    const suggested = await bot("autocomplete", { kind: "duty-status", query: "" });
    expect(suggested.body.options).toContainEqual({ name: "10-8", value: "available" });
    expect(suggested.body.options).not.toContainEqual({ name: "Off duty", value: "off_duty" });
    expect((await bot("autocomplete", { kind: "duty-status", query: "hosp" })).body.options).toEqual([
      { name: "at hospital", value: "at_hospital" }
    ]);

    // A picked suggestion sends the key; typing it out sends the name.
    expect((await bot("commands/duty-status", { status: "busy" })).body.statusName).toBe("Busy");
    expect((await bot("commands/duty-status", { status: "At Hospital" })).body.statusName).toBe(
      "at hospital"
    );
    expect((await bot("commands/duty-status", { status: "Lunch" })).status).toBe(400);
    expect((await bot("commands/units", {})).body.units[0].statusName).toBe("at hospital");
  });
});

describe("call priorities", () => {
  const createCall = async (extra: object = {}) =>
    (
      await api.must("owner", "POST", "/v1/cad/calls", {
        type: "Traffic stop",
        description: "Speeding on Pine Avenue",
        ...extra
      })
    ).call;

  it("starts new calls on the default", async () => {
    expect((await createCall()).priority).toBe("medium");
    await edit("callPriorities", (options) => [
      { label: "Officer down", color: "destructive" },
      ...options.map((o) => ({ ...o, isDefault: o.key === "low" }))
    ]);
    expect((await createCall()).priority).toBe("low");
    expect((await createCall({ priority: "officer_down" })).priority).toBe("officer_down");
  });

  it("needs exactly one default", async () => {
    const list = offered((await settings()).callPriorities);
    for (const isDefault of [true, false]) {
      const options = list.map((option) => ({ ...option, isDefault }));
      expect((await save("callPriorities", options)).status).toBe(400);
    }
    expect((await save("callPriorities", without("low")(list))).status).toBe(400);
  });

  it("lets a call keep a removed priority, but not take one", async () => {
    const [kept, other] = [await createCall({ priority: "high" }), await createCall()];
    await edit("callPriorities", without("high"));

    const patch = (id: string, body: object) =>
      api.call("owner", "PATCH", `/v1/cad/calls/${id}`, body);
    const edited = await patch(kept.id, { priority: "high", location: "Main Street" });
    expect(edited.body.call).toMatchObject({ priority: "high", location: "Main Street" });
    expect((await patch(other.id, { priority: "high" })).status).toBe(400);
    expect((await patch(kept.id, { priority: "low" })).body.call.priority).toBe("low");
    expect((await patch(kept.id, { priority: "high" })).status).toBe(400);
  });
});

describe("incident types", () => {
  it("can be added, used, filtered by and removed", async () => {
    await edit("incidentTypes", (options) => [...options, { label: "Hazmat", color: "warning" }]);
    const file = (type: string) =>
      api.call("owner", "POST", "/v1/cad/incidents", { type, title: "Fuel spill" });
    const { incident } = (await file("hazmat")).body;
    expect(incident.type).toBe("hazmat");

    await edit("incidentTypes", without("hazmat"));
    expect((await file("hazmat")).status).toBe(400);

    const { incidents } = await api.must("owner", "GET", "/v1/cad/incidents?type=hazmat");
    expect(incidents.map(({ id }: { id: string }) => id)).toEqual([incident.id]);
    const edited = await api.call("owner", "PATCH", `/v1/cad/incidents/${incident.id}`, {
      type: "hazmat",
      title: "Fuel spill, Pine Avenue"
    });
    expect(edited.body.incident).toMatchObject({ type: "hazmat", title: "Fuel spill, Pine Avenue" });
  });

  it("leaves the other lists alone", async () => {
    const before = await settings();
    await edit("incidentTypes", (options) => options.slice(0, 1));
    const after = await settings();
    expect(after.unitStatuses).toEqual(before.unitStatuses);
    expect(after.callPriorities).toEqual(before.callPriorities);
    expect((await save("incidentTypes", [])).status).toBe(400);
  });
});

describe("saving several settings at once", () => {
  const patch = (body: object) => api.call("owner", "PATCH", "/v1/cad/settings", body);

  it("saves all of it", async () => {
    const { status, body } = await patch({
      modules: { bolos: false },
      fireEms: { patientCareNotes: true },
      history: { retentionDays: 30 },
      incidentTypes: [{ label: "Flood", color: "info" }]
    });
    expect(status).toBe(200);
    expect(body.settings).toEqual(await settings());
    expect(body.settings).toMatchObject({
      modules: { bolos: false, dispatch: true },
      fireEms: { patientCareNotes: true },
      history: { retentionDays: 30 }
    });
    expect(offered(body.settings.incidentTypes)).toEqual([
      { key: "flood", label: "Flood", color: "info" }
    ]);

    const { entries } = await api.must("owner", "GET", "/v1/audit-logs?area=cad");
    expect(entries[0].metadata).toMatchObject({
      modules: { bolos: false },
      history: { retentionDays: 30 }
    });
  });

  it("saves none of it when one part is wrong", async () => {
    const before = await settings();
    const { total } = await api.must("owner", "GET", "/v1/audit-logs?area=cad");
    const refused = await patch({
      modules: { bolos: true },
      map: { source: "custom", imageUrl: "/images/map.png" },
      history: { retentionDays: 60 },
      unitStatuses: offered(before.unitStatuses),
      incidentTypes: []
    });
    expect(refused.status).toBe(400);
    expect(await settings()).toEqual(before);
    expect((await api.must("owner", "GET", "/v1/audit-logs?area=cad")).total).toBe(total);
  });

  it("keeps both of two saves made at the same time", async () => {
    const saves = await Promise.all([
      patch({ modules: { warrants: false } }),
      patch({ modules: { citations: false } })
    ]);
    expect(saves.map(({ status }) => status)).toEqual([200, 200]);
    expect((await settings()).modules).toMatchObject({ warrants: false, citations: false });
  });
});
