import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { internalSecret } from "@open8/service-config";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { startApi, type TestApi } from "./harness";
import { createWorld, type World } from "./world";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";
const GUILD_ID = "900000000000000001";

/** These stay reachable: one configures the CAD, the other is LiveKit reporting in. */
const ALWAYS_ON = ["GET /v1/cad/settings", "GET /v1/cad/settings/players", "PATCH /v1/cad/settings", "POST /v1/radio/webhook"];

let api: TestApi;
let world: World;
let livekit: Server;
const deletedRooms: string[] = [];

/** Stands in for LiveKit's room API, with two radio rooms and someone else's. */
async function startLivekitStub() {
  livekit = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const reply = (value: object) =>
      response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify(value));
    if (request.url?.endsWith("/ListRooms")) {
      return reply({ rooms: [{ name: "radio:one" }, { name: "radio:two" }, { name: "meeting" }] });
    }
    if (request.url?.endsWith("/DeleteRoom")) deletedRooms.push(JSON.parse(body).room);
    return reply({});
  });
  await new Promise<void>((resolve) => livekit.listen(0, "127.0.0.1", resolve));
  process.env.LIVEKIT_HOST_URL = `http://127.0.0.1:${(livekit.address() as AddressInfo).port}`;
}

beforeAll(async () => {
  await startLivekitStub();
  api = await startApi();
  world = await createWorld(api);

  const { db, schema } = await import("@open8/db");
  await db.insert(schema.discordConnections).values({ guildId: GUILD_ID });
  await db.insert(schema.gameConnections).values({
    status: "connected",
    credentials: { ciphertext: "x", iv: "x", tag: "x" } as never
  });
});

afterAll(async () => {
  await api?.stop();
  livekit?.close();
});

const save = (products: { cadEnabled?: boolean; radioEnabled?: boolean }) =>
  api.must("owner", "PATCH", "/v1/community", products);

const viewer = async (user: string) => (await api.must(user, "GET", "/v1/community")).viewer;

const internal = (method: "GET" | "POST", url: string, payload?: object) =>
  api.app.inject({ method, url, headers: { "x-internal-secret": internalSecret }, payload });

/** Every HTTP route under a product, answered as the owner, that isn't refused as "off". */
async function reachable(product: "cad" | "radio") {
  const open: string[] = [];
  for (const route of api.routes) {
    if (!route.url.startsWith(`/v1/${product}/`) || ("websocket" in route && route.websocket)) {
      continue;
    }
    for (const method of [route.method].flat()) {
      if (method === "HEAD" || method === "OPTIONS") continue;
      const url = route.url.replace(":recordType", "warrant").replace(/:\w+/g, UNKNOWN_ID);
      const { status, body } = await api.call(
        "owner",
        method as "GET",
        url,
        method === "GET" ? undefined : {}
      );
      if (status !== 403 || body.error.details?.reason !== "product_off") {
        open.push(`${method} ${route.url}`);
      }
    }
  }
  return open;
}

it("starts with both on, and only managers can change that", async () => {
  expect((await api.must("owner", "GET", "/v1/community")).community).toMatchObject({
    cadEnabled: true,
    radioEnabled: true
  });
  expect((await api.call("officer", "PATCH", "/v1/community", { cadEnabled: false })).status).toBe(
    403
  );
  expect((await api.call("owner", "PATCH", "/v1/community", { cadEnabled: "no" })).status).toBe(400);
});

describe("CAD off", () => {
  const command = async (name: string) =>
    (
      await internal("POST", `/internal/discord/commands/${name}`, {
        guildId: GUILD_ID,
        actorDiscordUserId: "1",
        status: "available"
      })
    ).json().error?.details?.reason;
  const polled = async () =>
    (await internal("GET", "/internal/integrations/poll-targets")).json().connections.length;

  it("refuses every CAD route, the owner included, and leaves Radio alone", async () => {
    expect(await polled()).toBe(1);
    expect(await command("units")).not.toBe("product_off");

    await save({ cadEnabled: false });
    expect((await reachable("cad")).sort()).toEqual(
      ALWAYS_ON.filter((route) => route.includes("/cad/"))
    );
    expect(await viewer("owner")).toMatchObject({ canAccessCad: false, canAccessRadio: true });
    expect((await api.call("officer", "GET", "/v1/radio/channels")).status).toBe(200);
    await expect(api.connect("owner", "/v1/cad/realtime")).rejects.toThrow("403");
  });

  it("stops the bot's duty commands and the game server polling", async () => {
    for (const name of ["duty-on", "duty-status", "duty-off", "units"]) {
      expect(await command(name), name).toBe("product_off");
    }
    expect(await polled()).toBe(0);
  });

  it("comes back as it was", async () => {
    await save({ cadEnabled: true });
    expect((await viewer("officer")).canAccessCad).toBe(true);
    expect((await api.call("officer", "GET", "/v1/cad/units")).status).toBe(200);
    expect(await api.connect("owner", "/v1/cad/realtime")).toBe("dispatch.snapshot");
    expect(await polled()).toBe(1);
  });
});

describe("Radio off", () => {
  it("hangs up every channel and refuses every Radio route", async () => {
    const { radioPresenceSnapshot, upsertRadioParticipant } = await import(
      "../src/lib/radio-realtime"
    );
    await api.must("owner", "POST", "/v1/radio/channels", { name: "Dispatch" });
    upsertRadioParticipant(
      { membershipId: world.memberIds.officer, channelId: "one" } as Parameters<
        typeof upsertRadioParticipant
      >[0],
      "PA_1"
    );

    // Saving something else leaves a call in progress alone.
    await save({ radioEnabled: true });
    expect(radioPresenceSnapshot()).toHaveLength(1);

    await save({ radioEnabled: false });
    await vi.waitFor(() => expect(radioPresenceSnapshot()).toEqual([]));
    expect(deletedRooms.sort()).toEqual(["radio:one", "radio:two"]);

    expect(await reachable("radio")).toEqual(
      ALWAYS_ON.filter((route) => route.includes("/radio/"))
    );
    expect(await viewer("owner")).toMatchObject({ canAccessCad: true, canAccessRadio: false });
    await expect(api.connect("owner", "/v1/radio/realtime")).rejects.toThrow("403");
  });

  it("comes back with its channels", async () => {
    await save({ radioEnabled: true });
    const { status, body } = await api.call("officer", "GET", "/v1/radio/channels");
    expect(status).toBe(200);
    expect(JSON.stringify(body)).toContain("Dispatch");
    expect(await api.connect("owner", "/v1/radio/realtime")).toBe("presence.snapshot");
  });
});
