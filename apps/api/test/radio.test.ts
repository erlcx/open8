import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { AccessToken, TokenVerifier } from "livekit-server-sdk";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { startApi, type TestApi } from "./harness";
import { createWorld, type World } from "./world";

const KEY = "devkey";
const SECRET = "devsecret_livekit_local_only_32chars";

interface Connected {
  identity: string;
  metadata: string;
  permission: { canPublish: boolean; canPublishData: boolean; canPublishSources: unknown[] };
}

let api: TestApi;
let world: World;
let livekit: Server;
let channelId: string;
/** Who is connected to the channel's room, by membership id. */
const room = new Map<string, Connected>();
/** LiveKit takes the request and never answers. */
let hanging = false;

/** Stands in for LiveKit's room API, with everyone in the one channel's room. */
async function startLivekitStub() {
  livekit = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw || "{}");
    const reply = (value: object, status = 200) =>
      response
        .writeHead(status, { "content-type": "application/json" })
        .end(JSON.stringify(value));
    const participant = room.get(body.identity);
    switch (request.url?.split("/").at(-1)) {
      case "ListRooms":
        if (hanging) return;
        return reply({ rooms: room.size ? [{ name: `radio:${channelId}` }] : [] });
      case "ListParticipants":
        return reply({ participants: body.room === `radio:${channelId}` ? [...room.values()] : [] });
      case "GetParticipant":
        return participant ? reply(participant) : reply({ msg: "not found" }, 404);
      case "UpdateParticipant":
        room.set(body.identity, {
          ...participant!,
          metadata: body.metadata,
          // LiveKit's JSON leaves out whatever is false.
          permission: { canPublish: false, canPublishData: false, ...body.permission }
        });
        return reply({});
      case "RemoveParticipant":
        return room.delete(body.identity) ? reply({}) : reply({ msg: "not found" }, 404);
      default:
        return reply({});
    }
  });
  await new Promise<void>((resolve) => livekit.listen(0, "127.0.0.1", resolve));
  process.env.LIVEKIT_HOST_URL = `http://127.0.0.1:${(livekit.address() as AddressInfo).port}`;
  process.env.LIVEKIT_API_KEY = KEY;
  process.env.LIVEKIT_API_SECRET = SECRET;
}

/** What LiveKit does with a token: let its holder in, and tell the API about it. */
async function connect(token: string) {
  const { sub, metadata, video } = await new TokenVerifier(KEY, SECRET).verify(token);
  const participant = {
    identity: sub!,
    metadata: metadata!,
    permission: {
      canPublish: Boolean(video!.canPublish),
      canPublishData: Boolean(video!.canPublishData),
      canPublishSources: video!.canPublishSources ?? []
    }
  };
  room.set(participant.identity, participant);

  const payload = JSON.stringify({
    event: "participant_joined",
    room: { name: video!.room },
    participant
  });
  const signature = new AccessToken(KEY, SECRET);
  signature.sha256 = createHash("sha256").update(payload).digest("base64");
  const response = await api.app.inject({
    method: "POST",
    url: "/v1/radio/webhook",
    headers: {
      "content-type": "application/webhook+json",
      authorization: await signature.toJwt()
    },
    payload
  });
  expect(response.statusCode).toBe(200);
}

const join = (user: string) => api.call(user, "POST", `/v1/radio/channels/${channelId}/join`);

async function joinAndConnect(user: string) {
  const { status, body } = await join(user);
  expect(status).toBe(200);
  await connect(body.token);
  return body.token as string;
}

const officer = () => {
  const connected = room.get(world.memberIds.officer);
  return connected && { ...connected, metadata: JSON.parse(connected.metadata) };
};

const setRules = (rules: object[]) =>
  api.must("owner", "PUT", `/v1/radio/channels/${channelId}/access`, { rules });

const moderate = (action: "mute" | "disconnect", body: object) =>
  api.must("owner", "POST", `/v1/radio/members/${world.memberIds.officer}/${action}`, body);

beforeAll(async () => {
  await startLivekitStub();
  api = await startApi();
  world = await createWorld(api);
  const { channel } = await api.must("owner", "POST", "/v1/radio/channels", { name: "Main" });
  channelId = channel.id;
});

afterAll(async () => {
  await api?.stop();
  livekit?.close();
});

beforeEach(() => room.clear());

describe("the token", () => {
  it("says which department someone is on the radio for", async () => {
    await joinAndConnect("officer");
    expect(officer()?.metadata.department).toEqual({
      name: "Patrol",
      shortName: "PTL",
      color: expect.stringMatching(/^#/)
    });
  });

  it("only lets a speaker use the microphone and announce it", async () => {
    const { body } = await join("officer");
    const { video, metadata } = await new TokenVerifier(KEY, SECRET).verify(body.token);
    expect(video).toMatchObject({
      room: `radio:${channelId}`,
      canPublish: true,
      canPublishData: true,
      canUpdateOwnMetadata: false
    });
    expect(video!.canPublishSources).toEqual(["microphone"]);
    expect(JSON.parse(metadata!)).toMatchObject({ priority: false, canSpeak: true });
  });

  it("doesn't let a listener send anything", async () => {
    await setRules([{ subjectType: "everyone", canJoin: true, canSpeak: false }]);
    const { body } = await join("officer");
    const { video } = await new TokenVerifier(KEY, SECRET).verify(body.token);
    expect(video).toMatchObject({ canPublish: false, canPublishData: false });
    await setRules([]);
  });
});

describe("losing access while connected", () => {
  const officerUrl = () => `/v1/members/${world.memberIds.officer}`;

  it.each(["suspend", "ban"])("%s removes them, and their old token too", async (action) => {
    const token = await joinAndConnect("officer");
    expect(officer()).toBeDefined();

    await api.must("owner", "POST", `${officerUrl()}/${action}`);
    await expect.poll(officer).toBeUndefined();
    await connect(token);
    expect(officer()).toBeUndefined();

    await api.must("owner", "POST", `${officerUrl()}/restore`);
    await connect(token);
    expect(officer()).toBeDefined();
  });

  it("removes someone whose rank no longer includes Radio, on a channel without rules", async () => {
    await joinAndConnect("officer");
    const rankUrl = `/v1/ranks/${world.rankIds.officer}`;
    await api.must("owner", "PATCH", rankUrl, { permissions: ["cad.access"] });
    await expect.poll(officer).toBeUndefined();
    await api.must("owner", "PATCH", rankUrl, { permissions: ["cad.access", "radio.access"] });
  });

  it("doesn't keep staff waiting for a voice server that hangs", async () => {
    hanging = true;
    const started = Date.now();
    await api.must("owner", "POST", `${officerUrl()}/suspend`);
    await api.must("owner", "POST", `${officerUrl()}/restore`);
    hanging = false;
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("removes everyone but staff when the channel is locked", async () => {
    const token = await joinAndConnect("officer");
    await joinAndConnect("owner");
    await api.must("owner", "POST", `/v1/radio/channels/${channelId}/lock`);
    await connect(token);
    expect([...room.values()]).toHaveLength(1);
    expect(officer()).toBeUndefined();
    await api.must("owner", "POST", `/v1/radio/channels/${channelId}/unlock`);
  });

  it("refuses old tokens while Radio is turned off", async () => {
    const token = await joinAndConnect("officer");
    await api.must("owner", "PATCH", "/v1/community", { radioEnabled: false });
    await connect(token);
    expect(officer()).toBeUndefined();
    await api.must("owner", "PATCH", "/v1/community", { radioEnabled: true });
  });
});

it("changes speech and priority in place", async () => {
  await joinAndConnect("officer");
  const rank = { subjectType: "rank", subjectId: world.rankIds.officer, canJoin: true };

  await setRules([{ ...rank, canSpeak: false }]);
  expect(officer()?.permission).toMatchObject({ canPublish: false, canPublishData: false });
  expect(officer()?.metadata).toMatchObject({ canSpeak: false, name: "officer" });

  await setRules([{ ...rank, canSpeak: true, priority: true }]);
  expect(officer()?.permission).toMatchObject({ canPublish: true, canPublishData: true });
  expect(officer()?.metadata).toMatchObject({ canSpeak: true, priority: true });
  await setRules([]);
});

describe("moderation", () => {
  it("takes publishing away from a muted member, whatever token they use", async () => {
    const token = await joinAndConnect("officer");
    await moderate("mute", { muted: true });
    expect(officer()?.permission.canPublish).toBe(false);

    await connect(token);
    expect(officer()?.permission.canPublish).toBe(false);
    expect(officer()?.metadata).toMatchObject({ canSpeak: false, mutedByStaff: true });

    await moderate("mute", { muted: false });
    expect(officer()?.permission.canPublish).toBe(true);
  });

  it("ends every token a disconnected member had, but lets them join again", async () => {
    const token = await joinAndConnect("officer");
    await moderate("disconnect", { channelId });
    expect(officer()).toBeUndefined();
    await connect(token);
    expect(officer()).toBeUndefined();

    await joinAndConnect("officer");
    expect(officer()).toBeDefined();
  });

  it("only moves someone who is connected", async () => {
    const { channel } = await api.must("owner", "POST", "/v1/radio/channels", { name: "Side" });
    const url = `/v1/radio/members/${world.memberIds.officer}/move`;
    const move = { fromChannelId: channelId, toChannelId: channel.id };
    expect((await api.call("owner", "POST", url, move)).status).toBe(423);

    const token = await joinAndConnect("officer");
    expect((await api.call("owner", "POST", url, move)).status).toBe(200);
    await connect(token);
    expect(officer()).toBeUndefined();
  });
});

it("doesn't count someone's own connection against the user limit", async () => {
  await api.must("owner", "PATCH", `/v1/radio/channels/${channelId}`, { userLimit: 1 });
  await joinAndConnect("officer");
  expect((await join("officer")).status).toBe(200);
  room.set("someone-else", { ...room.get(world.memberIds.officer)!, identity: "someone-else" });
  expect((await join("officer")).status).toBe(423);
  await api.must("owner", "PATCH", `/v1/radio/channels/${channelId}`, { userLimit: null });
});
