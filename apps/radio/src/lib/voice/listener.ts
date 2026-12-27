import { DisconnectReason, Room, RoomEvent } from "livekit-client";
import type { RadioTransmitMode } from "@open8/types";
import { errorMessage } from "@open8/api-client";

import { api, type JoinResponse } from "../api";
import { floorGain, type FloorHolder } from "./floor";
import { Receiver } from "./receiver";
import { isRefusal, Retry } from "./reconnect";

/** A channel someone listens to beside the one they're on, as the screen shows it. */
export interface ListenedChannel {
  channelId: string;
  channelName: string;
  state: "connecting" | "connected" | "reconnecting";
  /** Who is talking there right now. */
  transmitters: readonly FloorHolder[];
}

/** Why listening ended without the member asking for it. */
export interface ListeningEnded {
  channelId: string;
  channelName: string;
  message: string;
  /** Another window or device of theirs took over, so it isn't over for them. */
  elsewhere: boolean;
}

interface ListenerHooks {
  /** Something about it changed, or its volumes have to be worked out again. */
  changed: () => void;
  ended: (ended: ListeningEnded) => void;
}

/**
 * One connection that only hears a channel. Its token can't publish, so there's no
 * microphone, no floor to ask for and nothing to mute: it's connected or it isn't.
 */
export class ChannelListener {
  private state: ListenedChannel["state"] = "connecting";
  private receiver: Receiver | null = null;
  private retry = new Retry();
  private closed = false;

  constructor(
    readonly channelId: string,
    private channelName: string,
    private transmitMode: RadioTransmitMode,
    private outputDeviceId: string,
    private readonly hooks: ListenerHooks
  ) {
    void this.open();
  }

  get view(): ListenedChannel {
    return {
      channelId: this.channelId,
      channelName: this.channelName,
      state: this.state,
      transmitters: this.receiver ? Array.from(this.receiver.floor.values()) : []
    };
  }

  /** The browser is holding back the sound until the page is clicked. */
  get audioBlocked(): boolean {
    return this.state === "connected" && this.receiver?.room.canPlaybackAudio === false;
  }

  private async open() {
    let mint: JoinResponse;
    try {
      mint = await api.listen(this.channelId);
    } catch (err) {
      if (this.closed) return;
      if (isRefusal(err)) this.end(errorMessage(err));
      else this.reconnect();
      return;
    }
    if (this.closed) return;
    this.channelName = mint.channel.name;
    this.transmitMode = mint.channel.transmitMode;

    const receiver = new Receiver(new Room(), this.hooks.changed);
    const { room } = receiver;
    this.receiver = receiver;
    room.on(RoomEvent.Reconnecting, () => this.setState("reconnecting"));
    room.on(RoomEvent.Reconnected, () => {
      this.setState("connected");
      receiver.sync();
    });
    room.on(RoomEvent.AudioPlaybackStatusChanged, this.hooks.changed);
    try {
      await room.connect(mint.url, mint.token);
    } catch {
      if (!this.closed) this.reconnect();
      return;
    }
    if (this.closed) return;

    room.on(RoomEvent.Disconnected, (reason) => this.onDisconnected(reason));
    this.retry.reset();
    this.state = "connected";
    if (this.outputDeviceId) void this.setOutputDevice(this.outputDeviceId);
    receiver.sync();
  }

  private onDisconnected(reason?: DisconnectReason) {
    if (reason === DisconnectReason.DUPLICATE_IDENTITY) {
      this.end("You're listening to it in another window or on another device.", true);
    } else if (
      reason === DisconnectReason.PARTICIPANT_REMOVED ||
      reason === DisconnectReason.ROOM_DELETED
    ) {
      this.end("You were disconnected from it.");
    } else {
      this.reconnect();
    }
  }

  /** With a new token every time, so someone who lost access is refused instead. */
  private reconnect() {
    void this.receiver?.close();
    this.receiver = null;
    this.setState("reconnecting");
    this.retry.schedule(() => void this.open());
  }

  private setState(state: ListenedChannel["state"]) {
    this.state = state;
    this.hooks.changed();
  }

  private end(message: string, elsewhere = false) {
    void this.close();
    const { channelId, channelName } = this;
    this.hooks.ended({ channelId, channelName, message, elsewhere });
  }

  async close() {
    this.closed = true;
    this.retry.cancel();
    const receiver = this.receiver;
    this.receiver = null;
    await receiver?.close();
  }

  /** It was renamed or switched mode. */
  update(channel: { name: string; transmitMode: RadioTransmitMode }) {
    if (channel.name === this.channelName && channel.transmitMode === this.transmitMode) return;
    this.channelName = channel.name;
    this.transmitMode = channel.transmitMode;
    this.hooks.changed();
  }

  /** `volumeOf` is what this listener wants to hear of someone, before one-at-a-time and priority. */
  setVolumes(volumeOf: (membershipId: string) => number) {
    const { receiver, transmitMode } = this;
    receiver?.setVolumes(
      (id) => volumeOf(id) * floorGain(id, receiver.floor, NOT_TALKING, transmitMode)
    );
  }

  async setOutputDevice(deviceId: string) {
    this.outputDeviceId = deviceId;
    await this.receiver?.room
      .switchActiveDevice("audiooutput", deviceId || "default")
      .catch(() => {});
  }

  async startAudio() {
    await this.receiver?.room.startAudio().catch(() => {});
  }
}

const NOT_TALKING = { membershipId: "", priority: false, transmitting: false, transmitStartedAt: 0 };
