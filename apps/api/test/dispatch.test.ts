import type { Socket } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, schema } from "@open8/db";
import type { PermissionKey } from "@open8/permissions";
import { internalSecret } from "@open8/service-config";
import { and, eq, isNotNull, isNull } from "drizzle-orm";

import { startApi, type TestApi } from "./harness";

const { cadBolos, cadCalls, cadUnits, gameConnections } = schema;

const memberIds: Record<string, string> = {};

/** What each member may do, through a community rank of their own. */
const members: Record<string, PermissionKey[]> = {
  dispatcher: ["cad.access", "cad.dispatch"],
  adam: ["cad.access", "cad.units.manage", "cad.calls.self"],
  boy: ["cad.access", "cad.units.manage"],
  detective: ["cad.access", "cad.records.read"],
  visitor: ["cad.access"]
};

let api: TestApi;

beforeAll(async () => {
  api = await startApi();
  await api.signUp("owner");
  await api.must("owner", "POST", "/v1/community", {
    name: "Test County",
    timezone: "UTC",
    accessMode: "public"
  });
  for (const [name, permissions] of Object.entries(members)) {
    await api.signUp(name);
    const { member } = await api.must(name, "POST", "/v1/join");
    memberIds[name] = member.id;
    const { rank } = await api.must("owner", "POST", "/v1/ranks", { name, permissions });
    await api.must("owner", "POST", `/v1/ranks/${rank.id}/members/${member.id}`);
  }
});

afterAll(() => api?.stop());

beforeEach(async () => {
  await db.delete(cadUnits);
  await db.delete(cadCalls);
});

const times = (count: number) => Array.from({ length: count }, (_, index) => index);

const newCall = async (user = "dispatcher") =>
  (await api.must(user, "POST", "/v1/cad/calls", { type: "Traffic stop", description: "Speeding" }))
    .call;
const goOnDuty = async (user: string) => (await api.must(user, "POST", "/v1/cad/units", {})).unit;
const assign = (callId: string, unitId: string) =>
  api.call("dispatcher", "POST", `/v1/cad/calls/${callId}/assign`, { unitId });
const callStatus = async (id: string) =>
  (await db.query.cadCalls.findFirst({ where: eq(cadCalls.id, id) }))?.status;
const setModules = (modules: Record<string, boolean>) =>
  api.must("owner", "PATCH", "/v1/cad/settings", { modules });

describe("at the same time", () => {
  it("numbers calls and incidents one after another", async () => {
    const calls = await Promise.all(times(8).map(() => newCall()));
    expect(calls.map((call) => call.callNumber).sort()).toEqual(times(8).map((n) => n + 1));

    const incidents = await Promise.all(
      times(8).map(() =>
        api.must("owner", "POST", "/v1/cad/incidents", { type: "fire", title: "Smoke" })
      )
    );
    expect(incidents.map(({ incident }) => incident.incidentNumber).sort()).toEqual(
      times(8).map((n) => n + 1)
    );
  });

  it("never leaves a unit on a closed call", async () => {
    const unit = await goOnDuty("adam");
    for (const _ of times(15)) {
      const call = await newCall();
      await Promise.all([
        assign(call.id, unit.id),
        api.must("dispatcher", "POST", `/v1/cad/calls/${call.id}/close`, {})
      ]);
      const { units } = await api.must("dispatcher", "GET", "/v1/cad/units");
      expect(units[0].assignedCallId).toBeNull();
    }
  });

  it("closes a call once", async () => {
    const call = await newCall();
    const results = await Promise.all(
      times(4).map(() => api.call("dispatcher", "POST", `/v1/cad/calls/${call.id}/close`, {}))
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 423, 423, 423]);
    const entries = await db.query.auditLogs.findMany({
      where: and(
        eq(schema.auditLogs.objectId, call.id),
        eq(schema.auditLogs.action, "call.closed")
      )
    });
    expect(entries).toHaveLength(1);
  });

  it("doesn't change the status of a unit that went off duty", async () => {
    for (const _ of times(15)) {
      const unit = await goOnDuty("adam");
      await Promise.all([
        api.call("adam", "PATCH", `/v1/cad/units/${unit.id}/status`, { status: "busy" }),
        api.must("adam", "POST", `/v1/cad/units/${unit.id}/off-duty`)
      ]);
    }
    const ended = await db.query.cadUnits.findMany({ where: isNotNull(cadUnits.offDutyAt) });
    expect(new Set(ended.map((unit) => unit.status))).toEqual(new Set(["off_duty"]));
  });
});

describe("duty", () => {
  const onDuty = () => db.query.cadUnits.findMany({ where: isNull(cadUnits.offDutyAt) });

  it("ends with a suspension, even one that lands while going on duty", async () => {
    for (const _ of times(15)) {
      await Promise.all([
        api.call("adam", "POST", "/v1/cad/units", {}),
        api.must("owner", "POST", `/v1/members/${memberIds.adam}/suspend`)
      ]);
      expect(await onDuty()).toEqual([]);
      await api.must("owner", "POST", `/v1/members/${memberIds.adam}/restore`);
    }
  });

  it("starts once", async () => {
    const results = await Promise.all(
      times(4).map(() => api.call("adam", "POST", "/v1/cad/units", {}))
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 409, 409, 409]);
  });

  it("ends with the department, whose name can then be used again", async () => {
    for (const _ of times(10)) {
      const { department } = await api.must("owner", "POST", "/v1/departments", {
        name: "Marine",
        shortName: "MAR"
      });
      const seat = `/v1/departments/${department.id}/members/${memberIds.adam}`;
      await api.must("owner", "POST", seat);
      const [archived, , removed] = await Promise.all([
        api.call("owner", "POST", `/v1/departments/${department.id}/archive`),
        api.call("adam", "POST", "/v1/cad/units", { departmentId: department.id }),
        api.call("owner", "DELETE", seat)
      ]);
      expect(archived.status).toBe(200);
      expect(removed.status).toBeLessThan(500);
      expect(await onDuty()).toEqual([]);
    }
  });
});

describe("a call left without units", () => {
  it("reopens when the last unit moves away or goes off duty", async () => {
    const [adam, boy] = [await goOnDuty("adam"), await goOnDuty("boy")];
    const [first, second] = [await newCall(), await newCall()];
    await assign(first.id, adam.id);
    await assign(first.id, boy.id);

    await assign(second.id, adam.id);
    expect(await callStatus(first.id)).toBe("assigned");
    await assign(second.id, boy.id);
    expect(await callStatus(first.id)).toBe("pending");

    // Both leave at once: whoever is last has to notice.
    await Promise.all([
      api.must("adam", "POST", `/v1/cad/units/${adam.id}/off-duty`),
      api.must("boy", "POST", `/v1/cad/units/${boy.id}/off-duty`)
    ]);
    expect(await callStatus(second.id)).toBe("pending");
  });

  it("reopens when its unit starts a call of its own", async () => {
    const unit = await goOnDuty("adam");
    const call = await newCall();
    await assign(call.id, unit.id);
    await newCall("adam");
    expect(await callStatus(call.id)).toBe("pending");
  });
});

describe("permissions", () => {
  it("lets dispatchers end calls but not edit them", async () => {
    const [first, second] = [await newCall(), await newCall()];
    const send = (user: string, method: "POST" | "PATCH", path: string) =>
      api.call(user, method, `/v1/cad/calls/${path}`, { type: "Pursuit" });
    expect((await send("adam", "POST", `${first.id}/close`)).status).toBe(403);
    expect((await send("adam", "POST", `${first.id}/cancel`)).status).toBe(403);
    expect((await send("dispatcher", "PATCH", first.id)).status).toBe(403);
    expect((await send("dispatcher", "POST", `${first.id}/close`)).status).toBe(200);
    expect((await send("dispatcher", "POST", `${second.id}/cancel`)).status).toBe(200);
  });

  it("only sends units and calls to those who may read them", async () => {
    await goOnDuty("adam");
    await newCall();

    for (const [user, count] of [
      ["dispatcher", 1],
      ["boy", 1],
      ["visitor", 0]
    ] as const) {
      const { dispatch } = await api.must(user, "GET", "/v1/cad/bootstrap");
      expect([dispatch.units.length, dispatch.calls.length], user).toEqual([count, count]);

      const socket = await openSocket(user);
      expect((await socket.next("dispatch.snapshot")).snapshot.calls, user).toHaveLength(count);
      await newCall();
      await setModules({ mdt: false });
      await setModules({ mdt: true });
      const heard = await socket.until("access.changed");
      expect(heard.includes("dispatch.updated"), user).toBe(count > 0);
      socket.close();
      await db.delete(cadCalls);
      await newCall();
    }
  });
});

it("closes the live feed of someone who signed out", async () => {
  const socket = await openSocket("boy");
  await socket.next("dispatch.snapshot");
  api.signedOut.add("boy");
  // Anything that changes access asks every open socket again, as does a timer.
  await api.must("owner", "POST", `/v1/members/${memberIds.visitor}/suspend`);
  api.signedOut.delete("boy");
  await api.must("owner", "POST", `/v1/members/${memberIds.visitor}/restore`);
  await expect.poll(socket.closed).toBe(true);
});

/** Collects what the CAD socket sends to `user`. */
async function openSocket(user: string) {
  const socket = await api.app.injectWS("/v1/cad/realtime", {
    headers: { cookie: `as=${user}` },
    socket: { remoteAddress: "127.0.0.1" } as Socket
  });
  const messages: { type: string; snapshot: { calls: unknown[] } }[] = [];
  socket.on("message", (data) => messages.push(JSON.parse(data.toString())));
  const next = (type: string) =>
    expect
      .poll(() => messages.some((message) => message.type === type), { timeout: 3000 })
      .toBe(true)
      .then(() => messages.find((message) => message.type === type)!);
  return {
    next,
    until: async (type: string) => {
      await next(type);
      return messages.map((message) => message.type);
    },
    closed: () => socket.readyState === socket.CLOSED,
    close: () => socket.terminate()
  };
}

it("refuses modules that are turned off", async () => {
  const off = async (module: string, user: string, method: "GET" | "POST", path: string) => {
    expect((await api.call(user, method, `/v1/cad${path}`, method === "POST" ? {} : undefined)).status).not.toBe(423);
    await setModules({ [module]: false });
    const { status } = await api.call(user, method, `/v1/cad${path}`, method === "POST" ? {} : undefined);
    await setModules({ [module]: true });
    return status;
  };
  // Units and calls serve two modules, and stay while either is on.
  expect(await off("dispatch", "dispatcher", "GET", "/calls")).toBe(200);
  await setModules({ fire_ems: false });
  expect(await off("dispatch", "dispatcher", "GET", "/calls")).toBe(423);
  expect(await off("dispatch", "adam", "POST", "/units")).toBe(423);
  await setModules({ fire_ems: true });
  expect(await off("fire_ems", "detective", "GET", "/incidents")).toBe(423);
  expect(await off("bolos", "detective", "GET", "/bolos")).toBe(423);
  expect(await off("mdt", "detective", "GET", "/search?q=a")).toBe(423);
  expect(await off("warrants", "detective", "GET", "/records/warrant")).toBe(423);
  expect(await off("warrants", "detective", "GET", "/records/citation")).toBe(200);
  // Filing a warrant means picking a civilian.
  expect(await off("civilians", "detective", "GET", "/civilians")).toBe(200);
});

it("counts and pages the whole history", async () => {
  const start = Date.UTC(2026, 0, 1);
  await db.insert(cadCalls).values(
    times(620).map((n) => ({
      callNumber: n + 1,
      type: "Noise",
      priority: "low",
      description: "Party",
      status: "resolved" as const,
      resolvedAt: new Date(start + n * 60_000)
    }))
  );
  await db.insert(cadBolos).values({
    type: "person",
    title: "Red sedan",
    active: false,
    deactivatedAt: new Date(start - 60_000)
  });

  const page = (query: string) => api.must("owner", "GET", `/v1/cad/history?${query}`);
  const last = await page("types=call,bolo,unit&limit=2&offset=619");
  expect(last.total).toBe(621);
  expect(last.entries).toMatchObject([
    { entityType: "call", title: "Noise", callNumber: 1, status: "resolved" },
    { entityType: "bolo", title: "Red sedan", subtitle: null, status: "inactive" }
  ]);
  expect(last.entries[0].occurredAt).toBe(new Date(start).toISOString());
  expect((await page("types=call&offset=700")).total).toBe(620);
  expect((await page("types=warrant")).entries).toEqual([]);
  await page("limit=5");
});

it("shows active BOLOs on the vehicle, its owner and in search", async () => {
  const { members: found } = await api.must("owner", "GET", "/v1/cad/members?search=adam");
  const register = async (displayName: string, plate: string) => {
    const { character } = await api.must("owner", "POST", "/v1/cad/civilians", {
      membershipId: found[0].membershipId,
      displayName
    });
    const { vehicle } = await api.must("owner", "POST", "/v1/cad/vehicles", {
      characterId: character.id,
      plate
    });
    return { character, vehicle };
  };
  const wanted = await register("Tariq Okafor", "XFL809");
  // Registered later, so it would otherwise be listed first.
  await register("Tariq Bello", "XFL810");
  await api.must("owner", "POST", "/v1/cad/bolos", {
    type: "vehicle",
    vehicleId: wanted.vehicle.id,
    title: "Driver armed"
  });

  const titles = async (user: string, path: string) =>
    (await api.must(user, "GET", `/v1/cad/${path}`)).bolos.map((bolo: { title: string }) => bolo.title);
  expect(await titles("detective", `vehicles/${wanted.vehicle.id}`)).toEqual(["Driver armed"]);
  expect(await titles("detective", `civilians/${wanted.character.id}`)).toEqual(["Driver armed"]);

  const byPlate = await api.must("detective", "GET", "/v1/cad/search?q=xfl");
  expect(byPlate.vehicles).toMatchObject([
    { plate: "XFL809", hasBolo: true },
    { plate: "XFL810", hasBolo: false }
  ]);
  expect(byPlate.bolos).toHaveLength(1);
  const byName = await api.must("detective", "GET", "/v1/cad/search?q=tariq");
  expect(byName.characters).toMatchObject([
    { displayName: "Tariq Okafor", hasBolo: true },
    { displayName: "Tariq Bello", hasBolo: false }
  ]);

  await setModules({ bolos: false });
  expect(await titles("detective", `vehicles/${wanted.vehicle.id}`)).toEqual([]);
  await setModules({ bolos: true });
});

it("ignores a health report from a disconnected game server", async () => {
  const [connection] = await db
    .insert(gameConnections)
    .values({ provider: "erlc", status: "disconnected" })
    .returning();
  await api.app.inject({
    method: "POST",
    url: `/internal/integrations/connections/${connection.id}/health`,
    headers: { "x-internal-secret": internalSecret },
    payload: { status: "connected" }
  });
  const after = await db.query.gameConnections.findFirst();
  expect(after?.status).toBe("disconnected");
});

describe("a new call", () => {
  it("goes out with the units a dispatcher picked", async () => {
    const [first, second] = [await goOnDuty("adam"), await goOnDuty("boy")];
    const { call } = await api.must("dispatcher", "POST", "/v1/cad/calls", {
      type: "Robbery",
      description: "River City Jewellers",
      unitIds: [first.id, second.id]
    });
    expect(call.status).toBe("assigned");
    // Calls can be looked up by the number people read out.
    const { units } = await api.must("dispatcher", "GET", `/v1/cad/calls/${call.callNumber}`);
    expect(units).toHaveLength(2);
  });

  it("doesn't let an officer send others", async () => {
    const other = await goOnDuty("boy");
    const own = await goOnDuty("adam");
    const { call } = await api.must("adam", "POST", "/v1/cad/calls", {
      type: "Traffic stop",
      description: "Speeding",
      unitIds: [other.id]
    });
    const { units } = await api.must("dispatcher", "GET", `/v1/cad/calls/${call.id}`);
    expect(units.map((unit: { id: string }) => unit.id)).toEqual([own.id]);
  });

  it("shows the vehicle on its plate only to those who may look vehicles up", async () => {
    const { character } = await api.must("owner", "POST", "/v1/cad/civilians", {
      membershipId: memberIds.visitor,
      displayName: "Tariq Okafor"
    });
    const { vehicle } = await api.must("owner", "POST", "/v1/cad/vehicles", {
      characterId: character.id,
      plate: "LKD402"
    });
    await api.must("owner", "POST", "/v1/cad/bolos", {
      type: "vehicle",
      vehicleId: vehicle.id,
      title: "Driver armed"
    });
    const { call } = await api.must("dispatcher", "POST", "/v1/cad/calls", {
      type: "Pursuit",
      description: "Northbound",
      plate: " lkd402 "
    });
    const seenBy = async (user: string) =>
      (await api.must(user, "GET", `/v1/cad/calls/${call.id}`)).vehicle;
    expect(await seenBy("owner")).toMatchObject({
      plate: "LKD402",
      ownerName: "Tariq Okafor",
      bolos: [{ title: "Driver armed" }]
    });
    expect(await seenBy("boy")).toBeNull();
  });
});

describe("closing a call as an officer", () => {
  it("works for the stop you started, while you're alone on it", async () => {
    await goOnDuty("adam");
    const second = await goOnDuty("boy");
    const call = await newCall("adam");
    const close = (user: string) => api.call(user, "POST", `/v1/cad/calls/${call.id}/close`, {});

    expect((await close("boy")).status).toBe(403);
    await assign(call.id, second.id);
    expect((await close("adam")).status).toBe(403);
    await api.must("dispatcher", "POST", `/v1/cad/calls/${call.id}/clear-unit`, { unitId: second.id });
    expect((await close("adam")).status).toBe(200);
    expect(await callStatus(call.id)).toBe("resolved");
  });

  it("doesn't work for a call dispatch gave you", async () => {
    const unit = await goOnDuty("adam");
    const call = await newCall();
    await assign(call.id, unit.id);
    expect((await api.call("adam", "POST", `/v1/cad/calls/${call.id}/close`, {})).status).toBe(403);
  });
});

describe("panic", () => {
  const panics = async () => (await api.must("dispatcher", "GET", "/v1/cad/bootstrap")).dispatch.panics;

  it("needs someone on duty or on the radio", async () => {
    expect((await api.call("adam", "POST", "/v1/panic")).status).toBe(423);
    expect(await panics()).toEqual([]);
  });

  it("is answered by dispatch and cleared by whoever raised it", async () => {
    await goOnDuty("adam");
    await Promise.all(times(3).map(() => api.must("adam", "POST", "/v1/panic")));
    const [alert, ...others] = await panics();
    expect(others).toEqual([]);

    expect((await api.call("boy", "POST", `/v1/panic/${alert.id}/acknowledge`)).status).toBe(403);
    expect((await api.call("boy", "POST", `/v1/panic/${alert.id}/clear`)).status).toBe(403);
    await api.must("dispatcher", "POST", `/v1/panic/${alert.id}/acknowledge`);
    expect((await panics())[0].acknowledgedByName).toBeTruthy();
    await api.must("adam", "POST", `/v1/panic/${alert.id}/clear`);
    expect(await panics()).toEqual([]);
  });

  it("ends with the shift", async () => {
    const unit = await goOnDuty("adam");
    await api.must("adam", "POST", "/v1/panic");
    await api.must("adam", "POST", `/v1/cad/units/${unit.id}/off-duty`);
    expect(await panics()).toEqual([]);
  });
});
