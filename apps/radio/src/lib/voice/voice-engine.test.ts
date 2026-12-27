import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DisconnectReason, RoomEvent } from "livekit-client";

import { api, ApiError, type JoinResponse } from "../api";
import { VoiceEngine } from "./voice-engine";

type Listener = (...args: unknown[]) => void;

const fake = vi.hoisted(() => {
  class Participant {
    volume = 1;
    isMicrophoneEnabled = false;
    permissions = { canPublish: true };
    isLocal = false;
    constructor(
      public identity: string,
      public name: string,
      public metadata: string
    ) {}
    setVolume(volume: number) {
      this.volume = volume;
    }
  }
  class RemoteParticipant extends Participant {}
  const microphone = { mediaStreamTrack: { readyState: "live" }, async mute() {}, stop() {} };
  class Room {
    static opened: Room[] = [];
    /** Who is on the channel already when we get there. */
    static people: RemoteParticipant[] = [];
    listeners = new Map<string, Listener[]>();
    remoteParticipants = new Map(Room.people.map((person) => [person.identity, person]));
    closed = false;
    token = "";
    canPlaybackAudio = true;
    sent: string[] = [];
    localParticipant = Object.assign(new Participant("me", "Me", "{}"), {
      isLocal: true,
      getTrackPublication: () => ({ track: microphone }),
      setMicrophoneEnabled: async (enabled: boolean) => {
        this.localParticipant.isMicrophoneEnabled = enabled;
      },
      publishData: async (data: Uint8Array) => void this.sent.push(new TextDecoder().decode(data))
    });
    constructor() {
      Room.opened.push(this);
    }
    on(event: string, listener: Listener) {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    }
    emit(event: string, ...args: unknown[]) {
      for (const listener of this.listeners.get(event) ?? []) listener(...args);
    }
    removeAllListeners() {
      this.listeners.clear();
    }
    async connect(_url: string, token: string) {
      this.token = token;
    }
    async switchActiveDevice() {}
    async disconnect() {
      this.closed = true;
    }
  }
  return { RemoteParticipant, Room };
});

vi.mock("../api", () => ({
  api: { join: vi.fn(), listen: vi.fn() },
  ApiError: class extends Error {
    constructor(
      public status: number,
      message: string
    ) {
      super(message);
    }
  }
}));
vi.mock("livekit-client", async (original) => ({
  ...(await original<object>()),
  Room: fake.Room,
  RemoteParticipant: fake.RemoteParticipant
}));

const access = { canSpeak: true, priority: false, mutedByStaff: false };

function mint(channelId: string, token = `talk:${channelId}`): JoinResponse {
  return {
    token,
    url: "ws://voice",
    room: `radio:${channelId}`,
    identity: {
      membershipId: "me",
      displayName: "Me",
      name: "Me",
      callsign: null,
      avatarUrl: null,
      department: null
    },
    channel: { id: channelId, slug: channelId, name: channelId, transmitMode: "single" },
    capability: { ...access, visible: true, canJoin: true, lockedOut: false },
    expiresInSeconds: 300
  };
}

const voice = (engine: VoiceEngine) => engine.getSnapshot();

async function connected(people: InstanceType<typeof fake.RemoteParticipant>[] = []) {
  const engine = new VoiceEngine();
  await engine.applyAudioSettings({
    inputDeviceId: "",
    outputDeviceId: "",
    tonesEnabled: false,
    masterVolume: 1,
    perUserVolume: {},
    channelVolume: { quiet: 0.5 }
  });
  fake.Room.people = people;
  await engine.connect("main", "Main");
  return { engine, room: fake.Room.opened[0] };
}

const person = (id: string, given: Partial<typeof access> = {}) =>
  new fake.RemoteParticipant(id, `Name of ${id}`, JSON.stringify({ ...access, ...given }));

const say = (room: InstanceType<typeof fake.Room>, from: unknown, message: string) =>
  room.emit(RoomEvent.DataReceived, new TextEncoder().encode(message), from, 0, "open8.floor");

beforeEach(() => {
  fake.Room.opened = [];
  fake.Room.people = [];
  vi.spyOn(api, "join").mockImplementation(async (channelId) => mint(channelId));
  vi.spyOn(api, "listen").mockImplementation(async (channelId) =>
    mint(channelId, `listen:${channelId}`)
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the floor", () => {
  it("takes the speaker from LiveKit and their priority from the signed metadata", async () => {
    const ann = person("ann", { priority: true });
    const { engine, room } = await connected([ann]);
    say(room, ann, "start");
    expect(voice(engine).transmitters).toMatchObject([
      { membershipId: "ann", displayName: "Name of ann", priority: true }
    ]);
    say(room, ann, "stop");
    expect(voice(engine).transmitters).toEqual([]);
  });

  it("ignores someone who may not speak, and messages without a sender", async () => {
    const listener = person("listener", { canSpeak: false });
    const { engine, room } = await connected([listener]);
    say(room, listener, "start");
    say(room, undefined, "start");
    expect(voice(engine).transmitters).toEqual([]);
  });

  it("knows who was already talking when joining", async () => {
    const ann = person("ann");
    ann.isMicrophoneEnabled = true;
    const { engine } = await connected([ann]);
    engine.setPttActive(true);
    expect(voice(engine)).toMatchObject({ transmitting: false, floorBlockedBy: "Name of ann" });
  });

  it("is clear again when the holder disconnects", async () => {
    const ann = person("ann");
    const { engine, room } = await connected([ann]);
    say(room, ann, "start");
    room.emit(RoomEvent.ParticipantDisconnected, ann);
    engine.setPttActive(true);
    expect(voice(engine).transmitting).toBe(true);
    expect(room.sent).toEqual(["start"]);
  });
});

describe("the connection", () => {
  it("doesn't join after leaving while the join was still running", async () => {
    let answer = (_mint: JoinResponse) => {};
    vi.mocked(api.join).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const engine = new VoiceEngine();
    const joining = engine.connect("main", "Main");
    await engine.leave();
    answer(mint("main"));
    await joining;
    expect(fake.Room.opened).toHaveLength(0);
    expect(voice(engine).connectionState).toBe("disconnected");
  });

  it("only keeps the last of two quick joins", async () => {
    const engine = new VoiceEngine();
    await Promise.all([engine.connect("main", "Main"), engine.connect("side", "Side")]);
    expect(fake.Room.opened.filter((room) => !room.closed)).toHaveLength(1);
    expect(voice(engine).activeChannelId).toBe("side");
  });

  it("says why it ended when staff disconnect it, and stays off", async () => {
    const { engine, room } = await connected();
    room.emit(RoomEvent.Disconnected, DisconnectReason.PARTICIPANT_REMOVED);
    expect(voice(engine)).toMatchObject({
      connectionState: "disconnected",
      activeChannelId: null,
      error: "You were disconnected from this channel."
    });
  });

  it("reconnects with a new token after a drop, without talking by itself", async () => {
    vi.useFakeTimers();
    const { engine, room } = await connected();
    engine.setPttActive(true);
    room.emit(RoomEvent.Disconnected, undefined);
    expect(voice(engine)).toMatchObject({ connectionState: "reconnecting", transmitting: false });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(api.join).toHaveBeenCalledTimes(2);
    expect(voice(engine).connectionState).toBe("connected");
  });

  it("stops talking the moment staff mute it, and can talk again without rejoining", async () => {
    const { engine, room } = await connected();
    const me = room.localParticipant;
    engine.setPttActive(true);

    me.permissions = { canPublish: false };
    me.metadata = JSON.stringify({ ...access, canSpeak: false, mutedByStaff: true });
    room.emit(RoomEvent.ParticipantPermissionsChanged, undefined, me);
    expect(voice(engine)).toMatchObject({ transmitting: false, mutedByStaff: true });
    engine.setPttActive(false);

    me.permissions = { canPublish: true };
    me.metadata = JSON.stringify(access);
    room.emit(RoomEvent.ParticipantPermissionsChanged, undefined, me);
    engine.setPttActive(true);
    expect(voice(engine).transmitting).toBe(true);
    expect(fake.Room.opened).toHaveLength(1);
  });
});

describe("listening to other channels", () => {
  const ref = (id: string) => ({ id, name: id, transmitMode: "open" as const });
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  /** The open connection to a channel, whichever way it was made. */
  const open = (token: string) =>
    fake.Room.opened.find((room) => room.token === token && !room.closed);
  const heardChannels = (engine: VoiceEngine) =>
    voice(engine).listening.map((channel) => channel.channelId);

  /** On "main" with ann, listening to `channels` with one person each. */
  async function listening(...channels: string[]) {
    const ann = person("ann");
    const { engine, room } = await connected([ann]);
    const people: Record<string, InstanceType<typeof fake.RemoteParticipant>> = {};
    for (const id of channels) {
      people[id] = person(`${id}-person`);
      fake.Room.people = [people[id]];
      engine.listen(ref(id));
      await settle();
    }
    return { engine, room, ann, people };
  }

  it("only ever talks on their own channel", async () => {
    const { engine, room } = await listening("side");
    engine.setPttActive(true);
    expect(room.sent).toEqual(["start"]);
    expect(open("listen:side")?.sent).toEqual([]);
    expect(open("listen:side")?.localParticipant.isMicrophoneEnabled).toBe(false);
  });

  it("says who talks where, and doesn't take their floor for this channel's", async () => {
    const { engine, people } = await listening("side");
    say(open("listen:side")!, people.side, "start");
    expect(voice(engine).transmitters).toEqual([]);
    expect(voice(engine).listening).toMatchObject([
      { channelId: "side", state: "connected", transmitters: [{ membershipId: "side-person" }] }
    ]);
    engine.setPttActive(true);
    expect(voice(engine).transmitting).toBe(true);
  });

  it("is quieter while their own channel is in use, unless someone there needs help", async () => {
    const { engine, room, ann, people } = await listening("side", "quiet");
    expect(people.side!.volume).toBe(1);
    expect(people.quiet!.volume).toBe(0.5);
    say(room, ann, "start");
    expect(people.side!.volume).toBe(0.25);
    expect(people.quiet!.volume).toBe(0.125);
    engine.setNeedHelp(new Set(["side-person"]));
    expect(people.side!.volume).toBe(1);
    engine.setNeedHelp(new Set());
    say(room, ann, "stop");
    expect(people.side!.volume).toBe(1);
    engine.setPttActive(true);
    expect(people.side!.volume).toBe(0.25);
    engine.setPttActive(false);
    engine.setDeafened(true);
    expect(people.side!.volume).toBe(0);
  });

  it("swaps with the channel they talk on, and leaves that one for any other", async () => {
    const { engine } = await listening("side");
    await engine.talkOn(ref("side"));
    await settle();
    expect(voice(engine).activeChannelId).toBe("side");
    expect(heardChannels(engine)).toEqual(["main"]);
    expect(open("listen:side")).toBeUndefined();
    expect(open("talk:main")).toBeUndefined();
    expect(open("talk:side")).toBeDefined();
    expect(open("listen:main")).toBeDefined();

    await engine.talkOn(ref("third"));
    expect(voice(engine).activeChannelId).toBe("third");
    expect(heardChannels(engine)).toEqual(["main"]);
  });

  it("stays as it was when the other channel won't have them", async () => {
    const { engine } = await listening("side");
    vi.mocked(api.join).mockRejectedValueOnce(Reflect.construct(ApiError, [423, "This channel is full."]) as ApiError);
    await expect(engine.talkOn(ref("side"))).rejects.toThrow("full");
    expect(voice(engine)).toMatchObject({ activeChannelId: "main", connectionState: "connected" });
    expect(heardChannels(engine)).toEqual(["side"]);
    expect(open("talk:main")).toBeDefined();
    expect(open("listen:side")).toBeDefined();
  });

  it("doesn't switch after leaving while the switch was still being asked for", async () => {
    const { engine } = await listening("side");
    let answer = (_mint: JoinResponse) => {};
    vi.mocked(api.join).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const switching = engine.talkOn(ref("side"));
    await engine.leave();
    answer(mint("side"));
    await switching;
    expect(voice(engine).activeChannelId).toBeNull();
  });

  it("goes on when staff move them, but not twice on the same channel", async () => {
    const { engine } = await listening("side", "other");
    engine.followMove({ membershipId: "me", fromChannelId: "main", toChannelId: "side" });
    await settle();
    expect(voice(engine).activeChannelId).toBe("side");
    expect(heardChannels(engine)).toEqual(["other"]);
  });

  it("says why it ended, and leaves everything else alone", async () => {
    const { engine } = await listening("side", "other");
    const ended = vi.fn();
    engine.onListeningEnded(ended);
    open("listen:side")!.emit(RoomEvent.Disconnected, DisconnectReason.PARTICIPANT_REMOVED);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ channelId: "side", elsewhere: false }));
    open("listen:other")!.emit(RoomEvent.Disconnected, DisconnectReason.DUPLICATE_IDENTITY);
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ channelId: "other", elsewhere: true }));
    expect(heardChannels(engine)).toEqual([]);
    expect(voice(engine).connectionState).toBe("connected");
  });

  it("goes on when only their own channel ends, and stops when another window takes over", async () => {
    const first = await listening("side");
    first.room.emit(RoomEvent.Disconnected, DisconnectReason.PARTICIPANT_REMOVED);
    expect(voice(first.engine).activeChannelId).toBeNull();
    expect(heardChannels(first.engine)).toEqual(["side"]);

    await first.engine.connect("main", "Main");
    open("talk:main")!.emit(RoomEvent.Disconnected, DisconnectReason.DUPLICATE_IDENTITY);
    expect(heardChannels(first.engine)).toEqual([]);
  });

  it("reconnects with a new token until it's refused", async () => {
    const { engine } = await listening("side");
    vi.useFakeTimers();
    open("listen:side")!.emit(RoomEvent.Disconnected, undefined);
    expect(voice(engine).listening[0]!.state).toBe("reconnecting");
    vi.mocked(api.listen).mockRejectedValueOnce(new Error("offline"));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(voice(engine).listening[0]!.state).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(voice(engine).listening[0]!.state).toBe("connected");

    open("listen:side")!.emit(RoomEvent.Disconnected, undefined);
    const refusal = Reflect.construct(ApiError, [423, "This channel is locked."]) as ApiError;
    vi.mocked(api.listen).mockRejectedValueOnce(refusal);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(voice(engine).listening).toEqual([]);
  });

  it("is over once they leave, also for one that was still connecting", async () => {
    const { engine } = await listening("side");
    let answer = (_mint: JoinResponse) => {};
    vi.mocked(api.listen).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    engine.listen(ref("late"));
    await engine.leave();
    answer(mint("late", "listen:late"));
    await settle();
    expect(heardChannels(engine)).toEqual([]);
    expect(fake.Room.opened.filter((room) => !room.closed)).toEqual([]);
  });
});

it("warns four seconds before cutting off a long transmission", async () => {
  const { engine } = await connected();
  vi.useFakeTimers();
  engine.setPttActive(true);
  await vi.advanceTimersByTimeAsync(25_900);
  expect(voice(engine).cutoffSoon).toBe(false);
  await vi.advanceTimersByTimeAsync(200);
  expect(voice(engine)).toMatchObject({ cutoffSoon: true, transmitting: true });
  await vi.advanceTimersByTimeAsync(4_000);
  expect(voice(engine)).toMatchObject({ cutoffSoon: false, transmitting: false, stuckPttWarning: true });
});
