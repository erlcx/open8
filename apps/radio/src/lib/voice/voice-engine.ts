import {
  ConnectionQuality,
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  RemoteParticipant,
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
  type FloorHolder,
  type LocalFloorState
} from "./floor";
import { playBusyTone, playEndTone, playStartTone } from "./tones";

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

export type VoiceQuality = "excellent" | "good" | "poor" | "lost" | "unknown";

/** How the engine's tone/volume behavior is configured from local settings. */
export interface VoiceAudioConfig {
  inputDeviceId: string;
  outputDeviceId: string;
  tonesEnabled: boolean;
  masterVolume: number;
  perUserVolume: Record<string, number>;
}

type InternalStatus = "idle" | "connecting" | "connected" | "reconnecting";

/** Auto-cut transmission after this long to guard against a stuck PTT key. */
const MAX_TRANSMIT_MS = 30_000;
/** Reconnect backoff schedule (ms) when the media connection drops unexpectedly. */
const RECONNECT_BACKOFF = [1_000, 2_000, 4_000, 8_000];
/** The microphone to use when the chosen one is gone. */
const SYSTEM_DEFAULT = { deviceId: "default" };
/** LiveKit data-channel topic announcing key-ups: the text "start" or "stop". */
const FLOOR_TOPIC = "open8.floor";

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
  speaking: [],
  transmitters: [],
  floorBlockedBy: null,
  preemptedBy: null,
  quality: {},
  error: null
};

/** The parts of the API-signed token metadata that decide who gets the floor. */
interface ParticipantAccess {
  canSpeak: boolean;
  priority: boolean;
  mutedByStaff: boolean;
}

function accessOf(participant: Participant): ParticipantAccess {
  return JSON.parse(participant.metadata || "{}") as ParticipantAccess;
}

/**
 * Owns the single LiveKit connection and every derived voice state. Framework-
 * agnostic: React subscribes via `subscribe`/`getSnapshot` (useSyncExternalStore).
 * The API is the only source of media authority: it mints a fresh token for every join
 * and reconnect, and changes or ends the live connection itself when access changes.
 */
export class VoiceEngine {
  private room: Room | null = null;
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

  /** Remote participants currently keyed up. */
  private floor = new Map<string, FloorHolder>();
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
    perUserVolume: {}
  };

  /** Counts joins and leaves, so whatever a newer one overtook knows to stop. */
  private attempt = 0;
  /** The room whose microphone is being opened, muted or unmuted right now. */
  private microphoneBusy: Room | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  /** Audio elements created by attaching remote tracks; removed on unsubscribe/teardown. */
  private audioElements = new Set<HTMLMediaElement>();

  private listeners = new Set<() => void>();
  private snapshot: VoiceSnapshot = IDLE_SNAPSHOT;

  // --- subscription -------------------------------------------------------

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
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
      audioBlocked: this.audioBlocked,
      muted: this.muted,
      deafened: this.deafened,
      deviceMissing: this.deviceMissing,
      poorConnection: this.poorConnection,
      stuckPttWarning: this.stuckPttWarning,
      speaking: this.speaking,
      transmitters: Array.from(this.floor.values()),
      floorBlockedBy: this.floorBlockedBy,
      preemptedBy: this.preemptedBy,
      quality: this.quality,
      error: this.errorMessage
    };
    for (const listener of this.listeners) listener();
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
  async connect(channelId: string, channelName: string | null) {
    const attempt = ++this.attempt;
    this.clearReconnect();
    this.reconnectAttempt = 0;
    this.errorMessage = null;
    this.activeChannelId = channelId;
    this.activeChannelName = channelName;
    this.status = "connecting";
    const closed = this.closeRoom();
    this.rebuild();
    await closed;
    if (attempt === this.attempt) await this.open(channelId);
  }

  private async open(channelId: string) {
    const attempt = this.attempt;
    const reconnecting = this.status === "reconnecting";

    let mint: JoinResponse;
    try {
      mint = await api.join(channelId);
    } catch (err) {
      if (attempt !== this.attempt) return;
      // A refusal is final. Anything else may just be the server restarting, or busy.
      const refused = err instanceof ApiError && err.status < 500 && err.status !== 429;
      if (reconnecting && !refused) this.scheduleReconnect();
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
    this.bindRoomEvents(room);
    this.room = room;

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
    this.reconnectAttempt = 0;
    if (this.audio.outputDeviceId) {
      void room.switchActiveDevice("audiooutput", this.audio.outputDeviceId).catch(() => {});
    }
    void this.syncMicrophone();
    this.syncFloor(room);
  }

  /** Leave the current channel and fully tear down the media connection. */
  async leave() {
    await this.stop(null);
  }

  /** Back to not being on any channel, with the reason to show if it wasn't asked for. */
  private async stop(error: string | null) {
    this.attempt += 1;
    this.clearReconnect();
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
    this.floor.clear();
    this.floorBlockedBy = null;
    this.preemptedBy = null;

    const room = this.room;
    this.room = null;
    // Listeners are gone by the time disconnect unsubscribes tracks, so the
    // per-track detach handler never fires here — sweep the elements ourselves.
    room?.removeAllListeners();
    for (const element of this.audioElements) {
      element.remove();
    }
    this.audioElements.clear();
    await room?.disconnect().catch(() => {});
  }

  // --- LiveKit events -----------------------------------------------------

  private bindRoomEvents(room: Room) {
    room.on(RoomEvent.Reconnecting, () => {
      this.status = "reconnecting";
      this.evaluateTransmit();
      this.rebuild();
    });
    room.on(RoomEvent.Reconnected, () => {
      this.status = "connected";
      this.syncFloor(room);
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
    room.on(RoomEvent.TrackSubscribed, (track) => {
      // LiveKit never plays subscribed audio on its own — every remote track must
      // be attached to a media element, or the room is silent.
      if (track.kind === Track.Kind.Audio) {
        const element = track.attach();
        this.audioElements.add(element);
        document.body.appendChild(element);
      }
      // Re-apply every gain, not just this participant's: on a floor-controlled
      // channel a new arrival changes what the others should be playing at.
      this.applyRemoteVolumes();
    });
    room.on(RoomEvent.TrackUnsubscribed, (track) => {
      for (const element of track.detach()) {
        element.remove();
        this.audioElements.delete(element);
      }
    });
    room.on(RoomEvent.ParticipantConnected, (participant) => {
      this.applyVolumeFor(participant);
    });
    room.on(RoomEvent.ParticipantDisconnected, (participant) => {
      delete this.quality[participant.identity];
      this.setKeyed(participant, false);
    });

    // Key-ups are announced over the data channel, and the state of the microphone
    // track backs that up: it reaches people who join halfway through, and it can't be
    // left out by a client that ignores the protocol.
    room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
      if (topic !== FLOOR_TOPIC || !participant) return;
      this.setKeyed(participant, new TextDecoder().decode(payload) === "start");
    });
    const onMicrophoneChanged = (_publication: unknown, participant: Participant) => {
      if (participant instanceof RemoteParticipant) {
        this.setKeyed(participant, participant.isMicrophoneEnabled);
      } else if (this.transmitting && this.microphoneBusy !== room && !participant.isMicrophoneEnabled) {
        // LiveKit mutes the track by itself when the device is gone.
        this.microphoneLost();
      }
    };
    room.on(RoomEvent.TrackPublished, onMicrophoneChanged);
    room.on(RoomEvent.TrackUnpublished, onMicrophoneChanged);
    room.on(RoomEvent.TrackMuted, onMicrophoneChanged);
    room.on(RoomEvent.TrackUnmuted, onMicrophoneChanged);

    // The API changes metadata and permissions in place when someone's access changes.
    const onAccessChanged = (_previous: unknown, participant: Participant) => {
      if (participant instanceof RemoteParticipant) {
        this.setKeyed(participant, this.floor.has(participant.identity));
      } else {
        this.applyOwnAccess(participant);
      }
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
  // Who is talking comes from LiveKit and their priority from the metadata the API signed
  // into their token, so nobody can claim either for themselves.

  /** Announce a local transmit start/stop to the rest of the room. */
  private publishFloor(message: "start" | "stop") {
    void this.room?.localParticipant
      .publishData(new TextEncoder().encode(message), { reliable: true, topic: FLOOR_TOPIC })
      .catch(() => {
        // The microphone track tells them too, a moment later.
      });
  }

  private setKeyed(participant: RemoteParticipant, keyed: boolean) {
    const { canSpeak, priority } = accessOf(participant);
    const id = participant.identity;
    if (keyed && canSpeak) {
      this.floor.set(id, {
        membershipId: id,
        displayName: participant.name || "Member",
        priority,
        at: this.floor.get(id)?.at ?? Date.now()
      });
    } else {
      this.floor.delete(id);
    }
    this.onFloorChanged();
  }

  /** Read who is keyed up from scratch, for whatever happened before we could listen. */
  private syncFloor(room: Room) {
    for (const participant of room.remoteParticipants.values()) {
      this.setKeyed(participant, participant.isMicrophoneEnabled);
    }
    this.onFloorChanged();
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
    const delay = RECONNECT_BACKOFF[Math.min(this.reconnectAttempt, RECONNECT_BACKOFF.length - 1)];
    this.reconnectAttempt += 1;
    this.clearReconnect();
    this.reconnectTimer = setTimeout(() => void this.open(channelId), delay);
  }

  private clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  /** The channel we're on was renamed or switched mode. */
  updateChannel(channel: { name: string; transmitMode: RadioTransmitMode }) {
    if (channel.name === this.activeChannelName && channel.transmitMode === this.transmitMode) return;
    this.activeChannelName = channel.name;
    this.transmitMode = channel.transmitMode;
    this.onFloorChanged();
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

  toggleMute() {
    this.setMuted(!this.muted);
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
    this.transmitTimer = setTimeout(() => {
      // Held past the safeguard: cut the mic, warn, and require a fresh press.
      this.transmitLockedOut = true;
      this.stuckPttWarning = true;
      this.evaluateTransmit();
      this.rebuild();
    }, MAX_TRANSMIT_MS);
  }

  private clearTransmitTimer() {
    if (this.transmitTimer) {
      clearTimeout(this.transmitTimer);
      this.transmitTimer = null;
    }
  }

  /** Start the sound a browser held back. Has to be called from a click or a key press. */
  async startAudio() {
    await this.room?.startAudio().catch(() => {});
  }

  // --- audio settings -----------------------------------------------------

  /** Apply device + volume settings (also called live from the settings dialog). */
  async applyAudioSettings(config: VoiceAudioConfig) {
    const inputChanged = config.inputDeviceId !== this.audio.inputDeviceId;
    const outputChanged = config.outputDeviceId !== this.audio.outputDeviceId;
    this.audio = config;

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
    const room = this.room;
    if (!room) return;
    for (const participant of room.remoteParticipants.values()) {
      this.applyVolumeFor(participant);
    }
  }

  private applyVolumeFor(participant: RemoteParticipant) {
    const perUser = this.audio.perUserVolume[participant.identity];
    const base = clamp01(this.audio.masterVolume) * clamp01(perUser ?? 1);
    const volume = this.deafened ? 0 : base * this.floorGainFor(participant.identity);
    participant.setVolume(volume, Track.Source.Microphone);
  }

  private floorGainFor(membershipId: string): number {
    return floorGain(membershipId, this.floor, this.localFloorState(), this.transmitMode);
  }
}
