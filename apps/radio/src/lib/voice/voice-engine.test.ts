import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DisconnectReason, RoomEvent } from "livekit-client";

import { api, type JoinResponse } from "../api";
import { VoiceEngine } from "./voice-engine";

type Listener = (...args: unknown[]) => void;

const fake = vi.hoisted(() => {
  class Participant {
    volume = 1;
    isMicrophoneEnabled = false;
    permissions = { canPublish: true };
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
    sent: string[] = [];
    localParticipant = Object.assign(new Participant("me", "Me", "{}"), {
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
    async connect() {}
    async disconnect() {
      this.closed = true;
    }
  }
  return { RemoteParticipant, Room };
});

vi.mock("../api", () => ({ api: { join: vi.fn() }, ApiError: class extends Error {} }));
vi.mock("livekit-client", async (original) => ({
  ...(await original<object>()),
  Room: fake.Room,
  RemoteParticipant: fake.RemoteParticipant
}));

const access = { canSpeak: true, priority: false, mutedByStaff: false };

function mint(channelId: string): JoinResponse {
  return {
    token: "token",
    url: "ws://voice",
    room: `radio:${channelId}`,
    identity: {
      membershipId: "me",
      displayName: "Me",
      name: "Me",
      callsign: null,
      avatarUrl: null,
      departmentLabel: null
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
    perUserVolume: {}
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
