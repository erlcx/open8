import {
  ConnectionQuality,
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  type LocalAudioTrack,
  type Participant
} from "livekit-client";
import type { RadioConnectionState, RadioDepartment, RadioTransmitMode } from "@open8/types";
import { errorMessage } from "@open8/api-client";

import { api, ApiError, type JoinResponse } from "../api";
import { clamp01 } from "../settings";
import {
  floorBlocker,
  floorGain,
  listenGain,
  type FloorHolder,
  type LocalFloorState
} from "./floor";
import { ChannelListener, type ListenedChannel, type ListeningEnded } from "./listener";
import { accessOf, FLOOR_TOPIC, Receiver } from "./receiver";
import { isRefusal, Retry } from "./reconnect";
import { playBusyTone, playCutoffTone, playEndTone, playMuteTone, playStartTone } from "./tones";

/**
 * The immutable view of the voice engine that React renders. `connectionState` is
 * the single 9-state enum from `@open8/types`; the extra booleans let the controls
 * surface modifiers (device missing, poor connection, staff/self mute) without ever
 * rendering "connected" while the media connection is actually down.
 */
export interface VoiceSnapshot {
  connectionState: RadioConnectionState;
  activeChannelId: string | null;
  activeChannelName: string | null;
  /** The signed-in member's own membership id once connected (else null). */
  selfMembershipId: string | null;
  /** The member's resolved radio identity from the mint — their on-air callsign. */
  identity: VoiceIdentity | null;
  /** The member's speak grant for the active channel (from the token mint). */
  canSpeak: boolean;
  /** True when a staff mute — not a missing grant — is what's blocking speech. */
  mutedByStaff: boolean;
  /** Whether the member is a priority speaker on the active channel. */
  priority: boolean;
  /** The active channel's floor-control mode. */
  transmitMode: RadioTransmitMode;
  transmitting: boolean;
  /** When this member started talking (ms, local clock), while they are. */
  transmittingSince: number | null;
  /** The browser is holding back the sound until the page is clicked. */
  audioBlocked: boolean;
  muted: boolean;
  deafened: boolean;
  deviceMissing: boolean;
  poorConnection: boolean;
  stuckPttWarning: boolean;
  /** They're about to be cut off for talking too long. */
  cutoffSoon: boolean;
  /** The channels they hear beside this one, in the order they were added. */
  listening: readonly ListenedChannel[];
  /** Membership ids currently speaking in the active channel (includes self). */
  speaking: readonly string[];
  /** Everyone else who is transmitting right now. */
  transmitters: readonly FloorHolder[];
  /**
   * Set while a `single`-mode channel refused this member's key-up because someone
   * else holds the floor — the name to show in "Channel busy — X is talking".
   */
  floorBlockedBy: string | null;
  /** Set when a priority speaker cut this member off mid-transmission. */
  preemptedBy: string | null;
  /** Live per-participant connection quality, keyed by membership id. */
  quality: Readonly<Record<string, VoiceQuality>>;
  /** Why the last join failed or the connection ended, in words, else null. */
  error: string | null;
}

/** The resolved on-air identity of the local member, straight from the token mint. */
export interface VoiceIdentity {
  displayName: string;
  name: string;
  callsign: string | null;
  avatarUrl: string | null;
  department: RadioDepartment | null;
}

export type { FloorHolder } from "./floor";
export type { ListenedChannel, ListeningEnded } from "./listener";

export type VoiceQuality = "excellent" | "good" | "poor" | "lost" | "unknown";

/** How the engine's tone/volume behavior is configured from local settings. */
export interface VoiceAudioConfig {
  inputDeviceId: string;
  outputDeviceId: string;
  tonesEnabled: boolean;
  masterVolume: number;
  perUserVolume: Record<string, number>;
  /** How loud each channel they listen to is, 0–1, by channel id. */
  channelVolume: Record<string, number>;
}

type InternalStatus = "idle" | "connecting" | "connected" | "reconnecting";

/** Auto-cut transmission after this long to guard against a stuck PTT key. */
const MAX_TRANSMIT_MS = 30_000;
/** How long before that they hear it coming, to finish their sentence. */
const CUTOFF_WARNING_MS = 4_000;
/** The microphone to use when the chosen one is gone. */
const SYSTEM_DEFAULT = { deviceId: "default" };

const IDLE_SNAPSHOT: VoiceSnapshot = {
  connectionState: "disconnected",
  activeChannelId: null,
  activeChannelName: null,
  selfMembershipId: null,
  identity: null,
  canSpeak: false,
  mutedByStaff: false,
  priority: false,
  transmitMode: "open",
  transmitting: false,
  transmittingSince: null,
  audioBlocked: false,
  muted: false,
  deafened: false,
  deviceMissing: false,
  poorConnection: false,
  stuckPttWarning: false,
  cutoffSoon: false,
  listening: [],
  speaking: [],
  transmitters: [],
  floorBlockedBy: null,
  preemptedBy: null,
  quality: {},
  error: null
};

/**
 * Owns the connection to the channel they're on, the ones that only listen to others beside
 * it, and every derived voice state. They only ever talk on the first. Framework-
 * agnostic: React subscribes via `subscribe`/`getSnapshot` (useSyncExternalStore).
 * The API is the only source of media authority: it mints a fresh token for every join
 * and reconnect, and changes or ends the live connection itself when access changes.
 */
export class VoiceEngine {
  private room: Room | null = null;
  /** Who is talking in that room, and their sound. */
  private receiver: Receiver | null = null;
  /** The other channels they hear, by channel id. */
  private listeners = new Map<string, ChannelListener>();
  private listeningEnded: ((ended: ListeningEnded) => void) | null = null;
  /** Members calling for help, who are heard at full volume on every channel. */
  private needHelp: ReadonlySet<string> = new Set();
  private status: InternalStatus = "idle";
  private errorMessage: string | null = null;

  private activeChannelId: string | null = null;
  private activeChannelName: string | null = null;
  private selfMembershipId: string | null = null;
  private identity: VoiceIdentity | null = null;
  private canSpeak = false;
  private mutedByStaff = false;
  private priority = false;
  private transmitMode: RadioTransmitMode = "open";

  private muted = false;
  /** The self-mute state to restore when un-deafening (deafen forces mute on). */
  private mutedBeforeDeafen = false;
  private deafened = false;
  private pttActive = false;
  private transmitting = false;
  private transmitLockedOut = false;
  private stuckPttWarning = false;
  private transmitTimer: ReturnType<typeof setTimeout> | null = null;
  private cutoffTimer: ReturnType<typeof setTimeout> | null = null;
  private cutoffSoon = false;

  /** Local clock reading of our own key-up, to settle ties for the floor. */
  private transmitStartedAt = 0;
  private floorBlockedBy: string | null = null;
  private preemptedBy: string | null = null;

  private deviceMissing = false;
  private audioBlocked = false;
  private poorConnection = false;
  private speaking: string[] = [];
  private quality: Record<string, VoiceQuality> = {};

  private audio: VoiceAudioConfig = {
    inputDeviceId: "",
    outputDeviceId: "",
    tonesEnabled: true,
    masterVolume: 1,
    perUserVolume: {},
    channelVolume: {}
  };

  /** Counts joins and leaves, so whatever a newer one overtook knows to stop. */
  private attempt = 0;
  /** Counts changes of channel, including ones still waiting to hear if they're allowed. */
  private switching = 0;
  /** The room whose microphone is being opened, muted or unmuted right now. */
  private microphoneBusy: Room | null = null;
  private retry = new Retry();

  private subscribers = new Set<() => void>();
  private snapshot: VoiceSnapshot = IDLE_SNAPSHOT;

  // --- subscription -------------------------------------------------------

  subscribe = (listener: () => void) => {
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  };

  getSnapshot = (): VoiceSnapshot => this.snapshot;

  private rebuild() {
    this.snapshot = {
      connectionState: this.deriveState(),
      activeChannelId: this.activeChannelId,
      activeChannelName: this.activeChannelName,
      selfMembershipId: this.selfMembershipId,
      identity: this.identity,
      canSpeak: this.canSpeak,
      mutedByStaff: this.mutedByStaff,
      priority: this.priority,
      transmitMode: this.transmitMode,
      transmitting: this.transmitting,
      transmittingSince: this.transmitting ? this.transmitStartedAt : null,
      audioBlocked:
        this.audioBlocked || [...this.listeners.values()].some((channel) => channel.audioBlocked),
      muted: this.muted,
      deafened: this.deafened,
      deviceMissing: this.deviceMissing,
      poorConnection: this.poorConnection,
      stuckPttWarning: this.stuckPttWarning,
      cutoffSoon: this.cutoffSoon,
      listening: Array.from(this.listeners.values(), (channel) => channel.view),
      speaking: this.speaking,
      transmitters: Array.from(this.floor.values()),
      floorBlockedBy: this.floorBlockedBy,
      preemptedBy: this.preemptedBy,
      quality: this.quality,
      error: this.errorMessage
    };
    for (const listener of this.subscribers) listener();
  }

  private get floor(): ReadonlyMap<string, FloorHolder> {
    return this.receiver?.floor ?? NOBODY;
  }

  private deriveState(): RadioConnectionState {
    if (this.status === "connecting") return "connecting";
    if (this.status === "reconnecting") return "reconnecting";
    if (this.status === "idle") return "disconnected";
    // status === "connected"
    if (this.transmitting) return "transmitting";
    if (this.deviceMissing) return "device_missing";
    if (this.poorConnection) return "poor_connection";
    return "connected";
  }

  // --- connect / leave ----------------------------------------------------

  /** Join a channel: mint a fresh token, then connect LiveKit to the returned room. */
  async connect(channelId: string, channelName: string | null, mint?: JoinResponse) {
    const attempt = ++this.attempt;
    this.switching += 1;
    this.retry.reset();
    this.errorMessage = null;
    this.activeChannelId = channelId;
    this.activeChannelName = channelName;
    this.status = "connecting";
    // The channel they talk on is heard anyway.
    const closed = Promise.all([this.closeRoom(), this.closeListener(channelId)]);
    this.rebuild();
    await closed;
    if (attempt === this.attempt) await this.open(channelId, mint);
  }

  private async open(channelId: string, minted?: JoinResponse) {
    const attempt = this.attempt;
    const reconnecting = this.status === "reconnecting";

    let mint: JoinResponse;
    try {
      mint = minted ?? (await api.join(channelId));
    } catch (err) {
      if (attempt !== this.attempt) return;
      if (reconnecting && !isRefusal(err)) this.scheduleReconnect();
      else await this.stop(err instanceof ApiError ? errorMessage(err) : "Couldn't join the channel.");
      return;
    }
    if (attempt !== this.attempt) return;

    this.canSpeak = mint.capability.canSpeak;
    this.mutedByStaff = mint.capability.mutedByStaff;
    this.priority = mint.capability.priority;
    this.transmitMode = mint.channel.transmitMode;
    this.activeChannelName = mint.channel.name;
    this.selfMembershipId = mint.identity.membershipId;
    this.identity = mint.identity;

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: {
        deviceId: this.audio.inputDeviceId || undefined,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });
    this.room = room;
    this.receiver = new Receiver(room, () => this.onFloorChanged());
    this.bindRoomEvents(room, this.receiver);

    try {
      await room.connect(mint.url, mint.token);
    } catch {
      if (attempt !== this.attempt) return;
      if (reconnecting) this.scheduleReconnect();
      else await this.stop("Couldn't reach the voice server.");
      return;
    }
    if (attempt !== this.attempt) {
      void room.disconnect();
      return;
    }

    room.on(RoomEvent.Disconnected, (reason) => this.onDisconnected(reason));
    this.status = "connected";
    this.retry.reset();
    if (this.audio.outputDeviceId) {
      void room.switchActiveDevice("audiooutput", this.audio.outputDeviceId).catch(() => {});
    }
    void this.syncMicrophone();
    this.receiver?.sync();
  }

  /** Get off the radio: the channel they're on and the ones they listen to. */
  async leave() {
    await Promise.all([this.stopListening(), this.stop(null)]);
  }

  // --- listening to other channels ----------------------------------------

  /**
   * Talk on this channel instead. From a channel they were listening to, the two swap: they
   * keep hearing the one they talked on. From any other, it's left behind. Refused, they
   * stay as they were, and this throws the reason.
   */
  async talkOn(channel: ChannelRef) {
    if (channel.id === this.activeChannelId) return;
    let mint: JoinResponse | undefined;
    if (this.activeChannelId !== null || this.listeners.has(channel.id)) {
      const request = ++this.switching;
      try {
        mint = await api.join(channel.id);
      } catch (err) {
        if (request !== this.switching) return;
        throw err;
      }
      if (request !== this.switching) return;
    }
    const before = this.activeChannelId;
    const { activeChannelName, transmitMode } = this;
    const swap = this.listeners.has(channel.id);
    const connecting = this.connect(channel.id, channel.name, mint);
    if (swap && before) {
      this.listen({ id: before, name: activeChannelName ?? "", transmitMode });
    }
    await connecting;
  }

  /** Hear a channel beside the one they're on. */
  listen({ id, name, transmitMode }: ChannelRef) {
    if (id === this.activeChannelId || this.listeners.has(id)) return;
    const listener: ChannelListener = new ChannelListener(
      id,
      name,
      transmitMode,
      this.audio.outputDeviceId,
      {
        changed: () => {
          if (this.listeners.get(id) !== listener) return;
          this.applyListenVolumes();
          this.rebuild();
        },
        ended: (ended) => {
          if (this.listeners.get(id) !== listener) return;
          this.listeners.delete(id);
          this.rebuild();
          this.listeningEnded?.(ended);
        }
      }
    );
    this.listeners.set(id, listener);
    this.rebuild();
  }

  /** Stop hearing one channel, or all of them. */
  async stopListening(channelId?: string) {
    const ids = channelId === undefined ? [...this.listeners.keys()] : [channelId];
    const closed = Promise.all(ids.map((id) => this.closeListener(id)));
    this.rebuild();
    await closed;
  }

  private async closeListener(channelId: string) {
    const listener = this.listeners.get(channelId);
    this.listeners.delete(channelId);
    await listener?.close();
  }

  /** Hear about listening that ended for a reason other than the member stopping it. */
  onListeningEnded(handler: (ended: ListeningEnded) => void) {
    this.listeningEnded = handler;
  }

  /** Who is calling for help right now, on any channel. */
  setNeedHelp(membershipIds: ReadonlySet<string>) {
    this.needHelp = membershipIds;
    this.applyListenVolumes();
  }

  /** Back to not being on any channel, with the reason to show if it wasn't asked for. */
  private async stop(error: string | null) {
    this.attempt += 1;
    this.switching += 1;
    this.retry.cancel();
    this.pttActive = false;
    const closed = this.closeRoom();
    this.status = "idle";
    this.activeChannelId = null;
    this.activeChannelName = null;
    this.selfMembershipId = null;
    this.identity = null;
    this.canSpeak = false;
    this.mutedByStaff = false;
    this.priority = false;
    this.transmitMode = "open";
    this.errorMessage = error;
    this.rebuild();
    await closed;
  }

  /** Drop the room and everything that was only true while in it. */
  private async closeRoom() {
    if (this.transmitting && this.audio.tonesEnabled) playEndTone();
    this.clearTransmitTimer();
    this.transmitting = false;
    // A key still held from before must not start talking on the next connection.
    this.transmitLockedOut = this.pttActive;
    this.stuckPttWarning = false;
    this.deviceMissing = false;
    this.audioBlocked = false;
    this.poorConnection = false;
    this.speaking = [];
    this.quality = {};
    this.floorBlockedBy = null;
    this.preemptedBy = null;

    const receiver = this.receiver;
    this.room = null;
    this.receiver = null;
    this.applyListenVolumes();
    await receiver?.close();
  }

  // --- LiveKit events -----------------------------------------------------

  private bindRoomEvents(room: Room, receiver: Receiver) {
    room.on(RoomEvent.Reconnecting, () => {
      this.status = "reconnecting";
      this.evaluateTransmit();
      this.rebuild();
    });
    room.on(RoomEvent.Reconnected, () => {
      this.status = "connected";
      receiver.sync();
      this.evaluateTransmit();
      this.rebuild();
    });
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
      this.audioBlocked = !room.canPlaybackAudio;
      this.rebuild();
    });
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      this.speaking = speakers.map((participant) => participant.identity);
      this.rebuild();
    });
    room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
      this.recordQuality(participant, quality);
      if (participant?.isLocal) {
        this.poorConnection = quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost;
      }
      this.rebuild();
    });
    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      delete this.quality[participant.identity];
    });

    // LiveKit mutes the track by itself when the device is gone.
    const onMicrophoneChanged = (_publication: unknown, participant: Participant) => {
      if (
        participant.isLocal &&
        this.transmitting &&
        this.microphoneBusy !== room &&
        !participant.isMicrophoneEnabled
      ) {
        this.microphoneLost();
      }
    };
    room.on(RoomEvent.TrackUnpublished, onMicrophoneChanged);
    room.on(RoomEvent.TrackMuted, onMicrophoneChanged);

    // The API changes metadata and permissions in place when someone's access changes.
    const onAccessChanged = (_previous: unknown, participant: Participant) => {
      if (participant.isLocal) this.applyOwnAccess(participant);
    };
    room.on(RoomEvent.ParticipantMetadataChanged, onAccessChanged);
    room.on(RoomEvent.ParticipantPermissionsChanged, onAccessChanged);

    room.on(RoomEvent.MediaDevicesError, () => this.microphoneLost());
    room.on(RoomEvent.MediaDevicesChanged, () => {
      if (this.deviceMissing) void this.syncMicrophone();
    });
  }

  private applyOwnAccess(participant: Participant) {
    const { priority, mutedByStaff } = accessOf(participant);
    this.canSpeak = Boolean(participant.permissions?.canPublish);
    this.priority = priority;
    this.mutedByStaff = mutedByStaff;
    this.evaluateTransmit();
    void this.syncMicrophone();
    this.applyRemoteVolumes();
    this.rebuild();
  }

  private recordQuality(participant: Participant | undefined, quality: ConnectionQuality) {
    if (!participant) return;
    const mapped: VoiceQuality =
      quality === ConnectionQuality.Excellent
        ? "excellent"
        : quality === ConnectionQuality.Good
          ? "good"
          : quality === ConnectionQuality.Poor
            ? "poor"
            : quality === ConnectionQuality.Lost
              ? "lost"
              : "unknown";
    this.quality = { ...this.quality, [participant.identity]: mapped };
  }

  // --- floor control ------------------------------------------------------
  //
  // There is no server round-trip, because a radio has to key up instantly. Two halves
  // make it hold up:
  //  - the *sender* refuses to open its mic when someone with equal-or-higher priority
  //    already holds the floor, which is what gives the person pressing the key useful
  //    feedback ("Channel busy — 2L-14 Dan"); and
  //  - the *receiver* independently silences everyone but the floor holder, so even a
  //    client that ignores the protocol can't make two voices come out of the speaker.

  /** Announce a local transmit start/stop to the rest of the room. */
  private publishFloor(message: "start" | "stop") {
    void this.room?.localParticipant
      .publishData(new TextEncoder().encode(message), { reliable: true, topic: FLOOR_TOPIC })
      .catch(() => {
        // The microphone track tells them too, a moment later.
      });
  }

  /**
   * Re-arbitrate after the floor changed: cut a local transmission that a priority
   * speaker just took over, re-apply ducking, and republish the snapshot.
   */
  private onFloorChanged() {
    if (this.transmitMode === "single" && this.transmitting) {
      const usurper = floorBlocker(this.floor.values(), this.localFloorState());
      if (usurper) {
        if (usurper.priority && !this.priority) this.preemptedBy = usurper.displayName;
        else this.refuseFloor(usurper);
        this.transmitLockedOut = true;
        this.evaluateTransmit();
      }
    }
    this.applyRemoteVolumes();
    this.rebuild();
  }

  private refuseFloor(holder: FloorHolder) {
    this.floorBlockedBy = holder.displayName;
    this.transmitLockedOut = true;
    if (this.audio.tonesEnabled) playBusyTone();
  }

  /** This client's own transmit state, as the floor arbitration sees it. */
  private localFloorState(): LocalFloorState {
    return {
      membershipId: this.selfMembershipId ?? "",
      priority: this.priority,
      transmitting: this.transmitting,
      transmitStartedAt: this.transmitStartedAt
    };
  }

  /**
   * On an unexpected drop, LiveKit's own ICE restart (Reconnecting) covers short
   * blips. A hard Disconnected that we didn't initiate triggers a full re-mint +
   * reconnect with backoff — never reusing the now-stale token — so a revoked
   * member is dropped cleanly instead of silently rejoining.
   */
  private onDisconnected(reason?: DisconnectReason) {
    // A server-side removal (staff disconnect / access revoked mid-session) must not
    // silently reconnect.
    if (reason === DisconnectReason.DUPLICATE_IDENTITY) {
      // The other window has the radio now, and would be heard twice next to this one.
      void this.stopListening();
      void this.stop("You joined Radio from another window or device.");
    } else if (
      reason === DisconnectReason.PARTICIPANT_REMOVED ||
      reason === DisconnectReason.ROOM_DELETED
    ) {
      void this.stop("You were disconnected from this channel.");
    } else {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    const channelId = this.activeChannelId;
    if (!channelId) return;
    this.status = "reconnecting";
    void this.closeRoom();
    this.rebuild();
    this.retry.schedule(() => void this.open(channelId));
  }

  /** Pick up channels that were renamed or switched mode. */
  updateChannels(channels: readonly ChannelRef[]) {
    for (const channel of channels) {
      this.listeners.get(channel.id)?.update(channel);
      if (channel.id !== this.activeChannelId) continue;
      if (channel.name === this.activeChannelName && channel.transmitMode === this.transmitMode) {
        continue;
      }
      this.activeChannelName = channel.name;
      this.transmitMode = channel.transmitMode;
      this.onFloorChanged();
    }
  }

  /** Staff moved someone. Only the connection that was moved follows. */
  followMove(move: { membershipId: string; fromChannelId: string; toChannelId: string }) {
    if (move.membershipId === this.selfMembershipId && move.fromChannelId === this.activeChannelId) {
      void this.connect(move.toChannelId, null);
    }
  }

  // --- push-to-talk + mute/deafen -----------------------------------------

  setPttActive(active: boolean) {
    if (this.pttActive === active) return;
    this.pttActive = active;
    if (!active) {
      // Releasing the key always clears a stuck-PTT lockout, a floor refusal, and a
      // preemption — the next press is a clean attempt at the floor.
      this.transmitLockedOut = false;
      this.stuckPttWarning = false;
      this.floorBlockedBy = null;
      this.preemptedBy = null;
    } else if (this.deviceMissing) {
      void this.syncMicrophone();
    }
    this.evaluateTransmit();
    this.rebuild();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    // Un-muting by hand is also how you get out of a deafen.
    if (!muted) this.deafened = false;
    this.mutedBeforeDeafen = muted;
    this.applyRemoteVolumes();
    this.evaluateTransmit();
    this.rebuild();
  }

  /** From a key or the tray, with the game in front: they have to hear which way it went. */
  toggleMute() {
    if (!this.canSpeak) return;
    this.setMuted(!this.muted);
    if (this.audio.tonesEnabled) playMuteTone(this.muted);
  }

  setDeafened(deafened: boolean) {
    if (deafened === this.deafened) return;
    if (deafened) {
      // Deafen implies self-mute (you can't hold a conversation you can't hear), but
      // remember whether the mic was already off so un-deafening puts it back the way
      // it was instead of stranding the member muted with no explanation.
      this.mutedBeforeDeafen = this.muted;
      this.muted = true;
    } else {
      this.muted = this.mutedBeforeDeafen;
    }
    this.deafened = deafened;
    this.applyRemoteVolumes();
    this.evaluateTransmit();
    this.rebuild();
  }

  toggleDeafen() {
    this.setDeafened(!this.deafened);
  }

  /** Whether the member should be transmitting right now, and reconcile the mic. */
  private evaluateTransmit() {
    const wanted =
      this.status === "connected" &&
      this.canSpeak &&
      this.pttActive &&
      !this.muted &&
      !this.deafened &&
      !this.transmitLockedOut &&
      !this.deviceMissing;
    if (wanted === this.transmitting) return;

    if (wanted && this.transmitMode === "single") {
      // On a one-at-a-time channel, refuse rather than talk over the holder.
      const blocker = floorBlocker(this.floor.values(), this.localFloorState());
      if (blocker) return this.refuseFloor(blocker);
    }

    this.transmitting = wanted;
    this.transmitStartedAt = wanted ? Date.now() : 0;
    void this.syncMicrophone();
    this.publishFloor(wanted ? "start" : "stop");
    // Our own transmission changes what we should be hearing (a priority key-up
    // silences or ducks everyone else), so re-apply receive gains here too.
    this.applyRemoteVolumes();

    if (wanted) {
      if (this.audio.tonesEnabled) playStartTone();
      this.startTransmitTimer();
    } else {
      if (this.audio.tonesEnabled) playEndTone();
      this.clearTransmitTimer();
    }
  }

  /**
   * Open the microphone if it isn't yet, and make it match `transmitting`. One change at
   * a time, so a quick release can't be overtaken by a slow key-up and leave it open.
   */
  private async syncMicrophone() {
    const room = this.room;
    if (!room || !this.canSpeak || this.microphoneBusy === room) return;
    this.microphoneBusy = room;
    const me = room.localParticipant;
    try {
      const track = me.getTrackPublication(Track.Source.Microphone)?.track as
        | LocalAudioTrack
        | undefined;
      if (!track) {
        // Published muted, ahead of the first key-up, so talking starts at once.
        const [opened] = await me
          .createTracks({ audio: true })
          .catch(() => me.createTracks({ audio: SYSTEM_DEFAULT }));
        await opened.mute();
        if (room !== this.room) {
          opened.stop();
          return;
        }
        await me.publishTrack(opened).catch((err) => {
          opened.stop();
          throw err;
        });
      } else if (track.mediaStreamTrack.readyState === "ended") {
        await track.restartTrack().catch(() => track.restartTrack(SYSTEM_DEFAULT));
      }
      this.deviceMissing = false;

      let open: boolean;
      do {
        open = this.transmitting;
        await me.setMicrophoneEnabled(open);
      } while (room === this.room && open !== this.transmitting);
    } catch {
      // The member can still listen; surface the gap. Losing the right to speak halfway
      // through ends up here too, and that isn't the microphone's fault.
      if (room === this.room && this.canSpeak) this.microphoneLost();
    } finally {
      // Someone who switched channels meanwhile has a newer change under way.
      if (this.microphoneBusy === room) this.microphoneBusy = null;
    }
    if (room === this.room) this.rebuild();
  }

  /** No usable microphone. Tried again when the devices or the chosen one change. */
  private microphoneLost() {
    this.deviceMissing = true;
    this.evaluateTransmit();
    this.rebuild();
  }

  private startTransmitTimer() {
    this.clearTransmitTimer();
    this.cutoffTimer = setTimeout(() => {
      this.cutoffSoon = true;
      if (this.audio.tonesEnabled) playCutoffTone();
      this.rebuild();
    }, MAX_TRANSMIT_MS - CUTOFF_WARNING_MS);
    this.transmitTimer = setTimeout(() => {
      // Held past the safeguard: cut the mic, warn, and require a fresh press.
      this.transmitLockedOut = true;
      this.stuckPttWarning = true;
      this.evaluateTransmit();
      this.rebuild();
    }, MAX_TRANSMIT_MS);
  }

  private clearTransmitTimer() {
    if (this.cutoffTimer) clearTimeout(this.cutoffTimer);
    if (this.transmitTimer) clearTimeout(this.transmitTimer);
    this.cutoffTimer = null;
    this.transmitTimer = null;
    this.cutoffSoon = false;
  }

  /** Start the sound a browser held back. Has to be called from a click or a key press. */
  async startAudio() {
    await Promise.all([
      this.room?.startAudio().catch(() => {}),
      ...Array.from(this.listeners.values(), (channel) => channel.startAudio())
    ]);
  }

  // --- audio settings -----------------------------------------------------

  /** Apply device + volume settings (also called live from the settings dialog). */
  async applyAudioSettings(config: VoiceAudioConfig) {
    const inputChanged = config.inputDeviceId !== this.audio.inputDeviceId;
    const outputChanged = config.outputDeviceId !== this.audio.outputDeviceId;
    this.audio = config;
    this.applyListenVolumes();
    if (outputChanged) {
      for (const channel of this.listeners.values()) {
        void channel.setOutputDevice(config.outputDeviceId);
      }
    }

    const room = this.room;
    if (room && this.status === "connected") {
      if (inputChanged) {
        await room
          .switchActiveDevice("audioinput", config.inputDeviceId || "default")
          .catch(() => {});
        if (this.deviceMissing) void this.syncMicrophone();
      }
      if (outputChanged) {
        await room
          .switchActiveDevice("audiooutput", config.outputDeviceId || "default")
          .catch(() => {});
      }
      this.applyRemoteVolumes();
    }
  }

  private applyRemoteVolumes() {
    this.receiver?.setVolumes(
      (id) =>
        this.volumeOf(id) * floorGain(id, this.floor, this.localFloorState(), this.transmitMode)
    );
    this.applyListenVolumes();
  }

  /** Channels they listen to are quieter while the one they talk on is in use. */
  private applyListenVolumes() {
    const ownChannelInUse = this.transmitting || this.floor.size > 0;
    for (const channel of this.listeners.values()) {
      const base = clamp01(this.audio.channelVolume[channel.channelId] ?? 1);
      channel.setVolumes(
        (id) => this.volumeOf(id) * base * listenGain(ownChannelInUse, this.needHelp.has(id))
      );
    }
  }

  /** How loud this member set someone, on whatever channel. */
  private volumeOf(membershipId: string): number {
    if (this.deafened) return 0;
    return clamp01(this.audio.masterVolume) * clamp01(this.audio.perUserVolume[membershipId] ?? 1);
  }
}

const NOBODY: ReadonlyMap<string, FloorHolder> = new Map();

/** What the engine needs to know about a channel to connect to it. */
interface ChannelRef {
  id: string;
  name: string;
  transmitMode: RadioTransmitMode;
}
