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
  sid: string;
  identity: string;
  metadata: string;
  permission: { canPublish: boolean; canPublishData: boolean; canPublishSources: unknown[] };
}

let api: TestApi;
let world: World;
let livekit: Server;
let channelId: string;
/** Who is connected to each channel's room, by identity. */
const rooms = new Map<string, Map<string, Connected>>();
const roomOf = (channel: string) => {
  const name = `radio:${channel}`;
  if (!rooms.has(name)) rooms.set(name, new Map());
  return rooms.get(name)!;
};
let connections = 0;
/** LiveKit takes the request and never answers. */
let hanging = false;

/** Stands in for LiveKit's room API. */
async function startLivekitStub() {
  livekit = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw || "{}");
    const reply = (value: object, status = 200) =>
      response
        .writeHead(status, { "content-type": "application/json" })
        .end(JSON.stringify(value));
    const room = rooms.get(body.room) ?? new Map<string, Connected>();
    const participant = room.get(body.identity);
    switch (request.url?.split("/").at(-1)) {
      case "ListRooms":
        if (hanging) return;
        return reply({
          rooms: [...rooms].filter(([, people]) => people.size > 0).map(([name]) => ({ name }))
        });
      case "ListParticipants":
        return reply({ participants: [...room.values()] });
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
    sid: `PA_${(connections += 1)}`,
    identity: sub!,
    metadata: metadata!,
    permission: {
      canPublish: Boolean(video!.canPublish),
      canPublishData: Boolean(video!.canPublishData),
      canPublishSources: video!.canPublishSources ?? []
    }
  };
  const people = roomOf(video!.room!.slice("radio:".length));
  const replaced = people.get(participant.identity);
  people.set(participant.identity, participant);
  await tellApi("participant_joined", video!.room!, participant);
  // One connection per identity in a room: the earlier one is hung up.
  if (replaced) await tellApi("participant_left", video!.room!, replaced);
  return participant;
}

async function tellApi(event: string, room: string, participant: Connected) {
  const payload = JSON.stringify({ event, room: { name: room }, participant });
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

/** Someone hangs up by themselves. */
async function hangUp(channel: string, identity: string) {
  const participant = roomOf(channel).get(identity)!;
  roomOf(channel).delete(identity);
  await tellApi("participant_left", `radio:${channel}`, participant);
}

const join = (user: string) => api.call(user, "POST", `/v1/radio/channels/${channelId}/join`);

async function joinAndConnect(user: string) {
  const { status, body } = await join(user);
  expect(status).toBe(200);
  await connect(body.token);
  return body.token as string;
}

const find = (channel: string, identity: string) => {
  const connected = roomOf(channel).get(identity);
  return connected && { ...connected, metadata: JSON.parse(connected.metadata) };
};
const officer = () => find(channelId, world.memberIds.officer);

const listen = (user: string, channel: string) =>
  api.call(user, "POST", `/v1/radio/channels/${channel}/listen`);

async function listenAndConnect(user: string, channel: string) {
  const { status, body } = await listen(user, channel);
  expect(status).toBe(200);
  await connect(body.token);
  return body.token as string;
}

/** The officer's connection that only listens. */
const listener = (channel = channelId) => find(channel, `${world.memberIds.officer}:listening`);

/** Who the API tells everyone is connected. Loaded late, once the harness set it up. */
const presence = async () =>
  (await import("../src/lib/radio-realtime")).radioPresenceSnapshot();

const createChannel = async (name: string): Promise<string> =>
  (await api.must("owner", "POST", "/v1/radio/channels", { name })).channel.id;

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

beforeEach(async () => {
  for (const [name, people] of rooms) {
    for (const identity of people.keys()) await hangUp(name.slice("radio:".length), identity);
  }
});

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
    expect(roomOf(channelId).size).toBe(1);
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
  const people = roomOf(channelId);
  const mine = people.get(world.memberIds.officer)!;
  people.set("someone-else:listening", { ...mine, identity: "someone-else:listening" });
  expect((await join("officer")).status).toBe(200);
  people.set("someone-else", { ...mine, identity: "someone-else" });
  expect((await join("officer")).status).toBe(423);
  // A full channel can still be listened to.
  expect((await listen("officer", channelId)).status).toBe(200);
  await api.must("owner", "PATCH", `/v1/radio/channels/${channelId}`, { userLimit: null });
});

describe("listening", () => {
  const officerUrl = () => `/v1/members/${world.memberIds.officer}`;
  let other: string;

  beforeAll(async () => {
    other = await createChannel("Other");
  });

  it("gets a token that can't publish, even for whoever may talk and has priority", async () => {
    await setRules([{ subjectType: "everyone", canJoin: true, canSpeak: true, priority: true }]);
    const { body } = await listen("officer", channelId);
    const { sub, video, metadata } = await new TokenVerifier(KEY, SECRET).verify(body.token);
    expect(sub).toBe(`${world.memberIds.officer}:listening`);
    expect(video).toMatchObject({
      room: `radio:${channelId}`,
      canSubscribe: true,
      canPublish: false,
      canPublishData: false,
      canUpdateOwnMetadata: false
    });
    expect(JSON.parse(metadata!)).toMatchObject({ canSpeak: false, priority: false });
    expect(body.capability).toMatchObject({ canSpeak: false, priority: false });
    await setRules([]);
  });

  it("never turns into talking when access changes", async () => {
    const rank = { subjectType: "rank", subjectId: world.rankIds.officer, canJoin: true };
    await setRules([{ ...rank, canSpeak: false }]);
    await listenAndConnect("officer", channelId);
    await setRules([{ ...rank, canSpeak: true, priority: true }]);
    await moderate("mute", { muted: true });
    await moderate("mute", { muted: false });
    expect(listener()?.permission).toMatchObject({ canPublish: false, canPublishData: false });
    expect(listener()?.metadata).toMatchObject({ canSpeak: false, priority: false });
    await setRules([]);
  });

  it("goes beside being on another channel, and on the same one from a second device", async () => {
    await joinAndConnect("officer");
    await listenAndConnect("officer", other);
    await listenAndConnect("officer", channelId);
    const mine = (await presence()).filter((p) => p.membershipId === world.memberIds.officer);
    expect(mine.map((p) => [p.channelId, p.listening])).toEqual(
      expect.arrayContaining([
        [channelId, false],
        [other, true],
        [channelId, true]
      ])
    );
    expect(mine).toHaveLength(3);
  });

  it("is still shown after a second device takes over the connection", async () => {
    await listenAndConnect("officer", other);
    await listenAndConnect("officer", other);
    expect((await presence()).filter((p) => p.channelId === other)).toHaveLength(1);
  });

  it("follows the rules for joining", async () => {
    await setRules([{ subjectType: "rank", subjectId: world.rankIds.admin, canJoin: true }]);
    expect((await listen("officer", channelId)).status).toBe(403);
    await setRules([]);
    await api.must("owner", "POST", `/v1/radio/channels/${channelId}/lock`);
    expect((await listen("officer", channelId)).status).toBe(423);
    await api.must("owner", "POST", `/v1/radio/channels/${channelId}/unlock`);
  });

  it("ends with a lock, with a suspension, and when the channel is deleted", async () => {
    const token = await listenAndConnect("officer", channelId);
    await listenAndConnect("officer", other);
    await api.must("owner", "POST", `/v1/radio/channels/${channelId}/lock`);
    expect(listener()).toBeUndefined();
    expect(listener(other)).toBeDefined();
    await connect(token);
    expect(listener()).toBeUndefined();
    await api.must("owner", "POST", `/v1/radio/channels/${channelId}/unlock`);

    await api.must("owner", "POST", `${officerUrl()}/suspend`);
    await expect.poll(() => listener(other)).toBeUndefined();
    await api.must("owner", "POST", `${officerUrl()}/restore`);

    const gone = await createChannel("Short lived");
    await listenAndConnect("officer", gone);
    await api.must("owner", "DELETE", `/v1/radio/channels/${gone}`);
    expect(listener(gone)).toBeUndefined();
  });

  it("is ended by staff on that channel only", async () => {
    await joinAndConnect("officer");
    const token = await listenAndConnect("officer", other);
    await moderate("disconnect", { channelId: other });
    expect(listener(other)).toBeUndefined();
    await connect(token);
    expect(listener(other)).toBeUndefined();
    // Anything that checks everyone again leaves the other channel alone.
    await moderate("mute", { muted: false });
    expect(officer()).toBeDefined();
    await listenAndConnect("officer", other);
    expect(listener(other)).toBeDefined();
  });

  it("goes on when staff move them to another channel", async () => {
    await joinAndConnect("officer");
    await listenAndConnect("officer", other);
    const url = `/v1/radio/members/${world.memberIds.officer}/move`;
    const target = await createChannel("Target");
    await api.must("owner", "POST", url, { fromChannelId: channelId, toChannelId: target });
    await moderate("mute", { muted: false });
    expect(listener(other)).toBeDefined();
    // Listening isn't being on a channel, so there's nobody to move from there.
    const move = { fromChannelId: other, toChannelId: channelId };
    expect((await api.call("owner", "POST", url, move)).status).toBe(423);
  });

  it("stops at five channels, and lets them swap one", async () => {
    const channels = await Promise.all([1, 2, 3, 4, 5].map((n) => createChannel(`Extra ${n}`)));
    for (const channel of channels) await listenAndConnect("officer", channel);
    expect((await listen("officer", other)).status).toBe(423);
    // One they have already doesn't count twice: a reconnect has to work.
    expect((await listen("officer", channels[0]!)).status).toBe(200);
    // They stopped one, and LiveKit hasn't told us yet.
    roomOf(channels[0]!).clear();
    expect((await listen("officer", other)).status).toBe(200);
  });

  it("doesn't count as being on the radio for a panic", async () => {
    await listenAndConnect("officer", other);
    expect((await api.call("officer", "POST", "/v1/panic")).status).toBe(423);
  });
});

describe("the order of channels", () => {
  const names = async () => {
    const { channels } = await api.must("owner", "GET", "/v1/radio/channels");
    return channels
      .filter((channel: { categoryId: string | null }) => channel.categoryId === categoryId)
      .map((channel: { name: string }) => channel.name);
  };
  const move = (id: string, body: object, user = "owner") =>
    api.call(user, "POST", `/v1/radio/channels/${id}/move`, body);
  let categoryId: string;

  it("puts a channel where it was asked to go, whatever the numbers were", async () => {
    const { category } = await api.must("owner", "POST", "/v1/radio/categories", { name: "Order" });
    categoryId = category.id;
    const ids: Record<string, string> = {};
    for (const name of ["Alpha", "Bravo", "Charlie"]) {
      const body = { name, categoryId, position: 7 };
      ids[name] = (await api.must("owner", "POST", "/v1/radio/channels", body)).channel.id;
    }
    expect((await move(ids.Charlie!, { position: 1 })).body.channel.position).toBe(1);
    expect(await names()).toEqual(["Alpha", "Charlie", "Bravo"]);
    await move(ids.Charlie!, { position: 0 });
    expect(await names()).toEqual(["Charlie", "Alpha", "Bravo"]);
    // Saving the form without a new category changes nothing.
    await move(ids.Charlie!, { categoryId });
    expect(await names()).toEqual(["Charlie", "Alpha", "Bravo"]);
    // From another category it goes last.
    await move(channelId, { categoryId });
    expect(await names()).toEqual(["Charlie", "Alpha", "Bravo", "Main"]);
    await move(channelId, { categoryId: null });
  });

  it("is only for people who manage channels", async () => {
    expect((await move(channelId, { position: 0 }, "officer")).status).toBe(403);
  });
});
