import {
  ConnectionQuality,
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  type Participant,
  type RemoteParticipant
} from "livekit-client";
import type { RadioConnectionState, RadioTransmitMode } from "@openten8/types";

import { api, ApiError, type JoinResponse } from "../api";
import { clamp01 } from "../settings";
import {
  floorBlockers,
  floorGain,
  type FloorHolder,
  type LocalFloorState
} from "./floor";
import { playBusyTone, playEndTone, playStartTone } from "./tones";

/**
 * The immutable view of the voice engine that React renders. `connectionState` is
 * the single 9-state enum from `@openten8/types`; the extra booleans let the controls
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
  muted: boolean;
  deafened: boolean;
  deviceMissing: boolean;
  poorConnection: boolean;
  stuckPttWarning: boolean;
  /** Membership ids currently speaking in the active channel (includes self). */
  speaking: readonly string[];
  /** Who is transmitting right now, keyed by membership id (floor protocol). */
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
  /** A human-readable error for denied/unavailable states, else null. */
  error: string | null;
}

/** The resolved on-air identity of the local member, straight from the token mint. */
export interface VoiceIdentity {
  displayName: string;
  name: string;
  callsign: string | null;
  avatarUrl: string | null;
  departmentLabel: string | null;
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
type DeniedReason = "permission" | "locked" | "unavailable" | null;

/** Auto-cut transmission after this long to guard against a stuck PTT key. */
const MAX_TRANSMIT_MS = 30_000;
/** Reconnect backoff schedule (ms) when the media connection drops unexpectedly. */
const RECONNECT_BACKOFF = [1_000, 2_000, 4_000, 8_000];
/** LiveKit data-channel topic carrying the floor protocol (who is keyed up). */
const FLOOR_TOPIC = "openten8.floor";
/** Drop a floor claim we never saw released (sender crashed / left ungracefully). */
const FLOOR_STALE_MS = MAX_TRANSMIT_MS + 5_000;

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

/** The wire shape of a floor-protocol message on `FLOOR_TOPIC`. */
interface FloorMessage {
  t: "start" | "stop";
  id: string;
  name: string;
  priority: boolean;
}

/**
 * Owns the single LiveKit connection and every derived voice state. Framework-
 * agnostic: React subscribes via `subscribe`/`getSnapshot` (useSyncExternalStore).
 * The API is the only source of media authority — the engine never joins a room
 * without a freshly-minted token, and re-mints (rather than reusing a stale token)
 * on every reconnect so a revoked member is dropped cleanly.
 */
export class VoiceEngine {
  private room: Room | null = null;
  private status: InternalStatus = "idle";
  private denied: DeniedReason = null;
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

  /** Remote participants currently keyed up, from the floor data channel. */
  private floor = new Map<string, FloorHolder>();
  /** Local clock reading of our own key-up, to settle ties for the floor. */
  private transmitStartedAt = 0;
  private floorBlockedBy: string | null = null;
  private preemptedBy: string | null = null;
  private floorSweepTimer: ReturnType<typeof setInterval> | null = null;

  private deviceMissing = false;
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

  private manuallyLeft = false;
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
    if (this.denied === "permission") return "no_permission";
    if (this.denied === "locked") return "channel_locked";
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
  async connect(channelId: string, channelName: string) {
    await this.teardownRoom();
    this.manuallyLeft = false;
    this.reconnectAttempt = 0;
    this.denied = null;
    this.errorMessage = null;
    this.deviceMissing = false;
    this.poorConnection = false;
    this.stuckPttWarning = false;
    this.activeChannelId = channelId;
    this.activeChannelName = channelName;
    this.status = "connecting";
    this.rebuild();

    let mint: JoinResponse;
    try {
      mint = await api.join(channelId);
    } catch (err) {
      this.handleJoinError(err);
      return;
    }

    await this.connectWithToken(mint);
  }

  private async connectWithToken(mint: JoinResponse) {
    this.canSpeak = mint.capability.canSpeak;
    this.mutedByStaff = mint.capability.mutedByStaff;
    this.priority = mint.capability.priority;
    this.transmitMode = mint.channel.transmitMode;
    this.activeChannelName = mint.channel.name;
    this.activeChannelId = mint.channel.id;
    this.selfMembershipId = mint.identity.membershipId;
    this.identity = {
      displayName: mint.identity.displayName,
      name: mint.identity.name,
      callsign: mint.identity.callsign,
      avatarUrl: mint.identity.avatarUrl,
      departmentLabel: mint.identity.departmentLabel
    };
    this.floor.clear();
    this.floorBlockedBy = null;
    this.preemptedBy = null;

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
    } catch (err) {
      this.errorMessage = "Couldn't reach the voice server.";
      this.status = "idle";
      await this.teardownRoom();
      this.rebuild();
      return;
    }

    this.status = "connected";
    if (this.audio.outputDeviceId) {
      await room.switchActiveDevice("audiooutput", this.audio.outputDeviceId).catch(() => {});
    }

    // Publish the mic muted-but-live so PTT is instant. Listeners (no speak grant)
    // never open a mic at all.
    if (this.canSpeak) {
      try {
        await room.localParticipant.setMicrophoneEnabled(true, {
          deviceId: this.audio.inputDeviceId || undefined
        });
        await room.localParticipant.setMicrophoneEnabled(false);
        this.deviceMissing = false;
      } catch {
        // No usable input device — the member can still listen; surface the gap.
        this.deviceMissing = true;
      }
    }

    this.startFloorSweep();
    this.applyRemoteVolumes();
    this.evaluateTransmit();
    this.rebuild();
  }

  private handleJoinError(err: unknown) {
    if (err instanceof ApiError) {
      if (err.code === "forbidden") {
        this.denied = "permission";
        this.errorMessage = err.message || "You don't have access to this channel.";
      } else if (err.code === "blocked") {
        this.denied = "locked";
        this.errorMessage = err.message || "This channel is locked.";
      } else if (err.status === 503) {
        this.denied = "unavailable";
        this.errorMessage = "Radio voice isn't available right now.";
      } else {
        this.errorMessage = err.message;
      }
    } else {
      this.errorMessage = "Couldn't join the channel.";
    }
    this.status = "idle";
    this.activeChannelId = this.denied ? this.activeChannelId : null;
    this.rebuild();
  }

  /** Leave the current channel and fully tear down the media connection. */
  async leave() {
    this.manuallyLeft = true;
    this.clearReconnect();
    this.setPttActive(false);
    await this.teardownRoom();
    this.status = "idle";
    this.activeChannelId = null;
    this.activeChannelName = null;
    this.selfMembershipId = null;
    this.identity = null;
    this.canSpeak = false;
    this.mutedByStaff = false;
    this.priority = false;
    this.transmitMode = "open";
    this.transmitting = false;
    this.deviceMissing = false;
    this.poorConnection = false;
    this.speaking = [];
    this.quality = {};
    this.floor.clear();
    this.floorBlockedBy = null;
    this.preemptedBy = null;
    this.denied = null;
    this.errorMessage = null;
    this.rebuild();
  }

  private async teardownRoom() {
    if (this.transmitTimer) {
      clearTimeout(this.transmitTimer);
      this.transmitTimer = null;
    }
    this.stopFloorSweep();
    const room = this.room;
    this.room = null;
    if (room) {
      room.removeAllListeners();
      await room.disconnect().catch(() => {});
    }
    // Listeners are gone by the time disconnect unsubscribes tracks, so the
    // per-track detach handler never fires here — sweep the elements ourselves.
    for (const element of this.audioElements) {
      element.remove();
    }
    this.audioElements.clear();
  }

  // --- LiveKit events -----------------------------------------------------

  private bindRoomEvents(room: Room) {
    room.on(RoomEvent.Reconnecting, () => {
      this.status = "reconnecting";
      this.rebuild();
    });
    room.on(RoomEvent.Reconnected, () => {
      this.status = "connected";
      this.reconnectAttempt = 0;
      this.applyRemoteVolumes();
      this.rebuild();
    });
    room.on(RoomEvent.Disconnected, (reason) => this.onDisconnected(reason));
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
      // Someone who left can't still be holding the floor.
      this.floor.delete(participant.identity);
      delete this.quality[participant.identity];
      this.onFloorChanged();
    });
    room.on(RoomEvent.DataReceived, (payload, _participant, _kind, topic) => {
      if (topic !== FLOOR_TOPIC) return;
      this.handleFloorMessage(payload);
    });
    room.on(RoomEvent.MediaDevicesError, () => {
      this.deviceMissing = true;
      this.rebuild();
    });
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
  // Who is keyed up travels over a LiveKit data-channel topic rather than a server
  // round-trip, because a radio has to key up instantly. Two halves make it hold up:
  //  - the *sender* refuses to open its mic when someone with equal-or-higher priority
  //    already holds the floor, which is what gives the person pressing the key useful
  //    feedback ("Channel busy — 2L-14 Dan"); and
  //  - the *receiver* independently silences everyone but the floor holder, so even a
  //    client that ignores the protocol can't make two voices come out of the speaker.
  // Priority is resolved server-side from the channel's access rules and stamped into
  // the token, so a client can't award itself the ability to override the net.

  /** Announce a local transmit start/stop to the rest of the room. */
  private publishFloor(t: "start" | "stop") {
    const room = this.room;
    if (!room || !this.selfMembershipId) return;
    const message: FloorMessage = {
      t,
      id: this.selfMembershipId,
      name: this.identity?.displayName ?? "Member",
      priority: this.priority
    };
    void room.localParticipant
      .publishData(new TextEncoder().encode(JSON.stringify(message)), {
        reliable: true,
        topic: FLOOR_TOPIC
      })
      .catch(() => {
        // A dropped floor announcement only costs coordination, never audio.
      });
  }

  private handleFloorMessage(payload: Uint8Array) {
    let message: FloorMessage;
    try {
      message = JSON.parse(new TextDecoder().decode(payload)) as FloorMessage;
    } catch {
      return;
    }
    if (!message?.id || message.id === this.selfMembershipId) return;

    if (message.t === "start") {
      this.floor.set(message.id, {
        membershipId: message.id,
        displayName: message.name || "Member",
        priority: Boolean(message.priority),
        at: Date.now()
      });
    } else {
      this.floor.delete(message.id);
    }
    this.onFloorChanged();
  }

  /**
   * Re-arbitrate after the floor changed: cut a local transmission that a priority
   * speaker just took over, re-apply ducking, and republish the snapshot.
   */
  private onFloorChanged() {
    if (this.transmitMode === "single" && this.transmitting) {
      const usurper = floorBlockers(this.floor.values(), this.localFloorState())[0];
      if (usurper) {
        this.preemptedBy = usurper.displayName;
        this.transmitLockedOut = true;
        this.evaluateTransmit();
      }
    }
    this.applyRemoteVolumes();
    this.rebuild();
  }

  /** This client's own transmit state, as the floor arbitration sees it. */
  private localFloorState(): LocalFloorState {
    return {
      priority: this.priority,
      transmitting: this.transmitting,
      transmitStartedAt: this.transmitStartedAt
    };
  }

  /** Drop claims from a client that vanished without sending its `stop`. */
  private startFloorSweep() {
    this.stopFloorSweep();
    this.floorSweepTimer = setInterval(() => {
      const cutoff = Date.now() - FLOOR_STALE_MS;
      let changed = false;
      for (const [id, holder] of this.floor) {
        if (holder.at < cutoff) {
          this.floor.delete(id);
          changed = true;
        }
      }
      if (changed) this.onFloorChanged();
    }, 5_000);
  }

  private stopFloorSweep() {
    if (this.floorSweepTimer) {
      clearInterval(this.floorSweepTimer);
      this.floorSweepTimer = null;
    }
  }

  /**
   * On an unexpected drop, LiveKit's own ICE restart (Reconnecting) covers short
   * blips. A hard Disconnected that we didn't initiate triggers a full re-mint +
   * reconnect with backoff — never reusing the now-stale token — so a revoked
   * member is dropped cleanly instead of silently rejoining.
   */
  private onDisconnected(reason?: DisconnectReason) {
    if (this.manuallyLeft) return;
    // A server-side removal (staff disconnect / access revoked mid-session) must not
    // silently reconnect.
    if (
      reason === DisconnectReason.DUPLICATE_IDENTITY ||
      reason === DisconnectReason.SERVER_SHUTDOWN ||
      reason === DisconnectReason.PARTICIPANT_REMOVED ||
      reason === DisconnectReason.ROOM_DELETED
    ) {
      this.status = "idle";
      if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
        this.denied = "permission";
        this.errorMessage = "You were disconnected from this channel.";
      }
      void this.teardownRoom();
      this.rebuild();
      return;
    }
    this.scheduleReconnect();
  }

  private scheduleReconnect() {
    if (this.manuallyLeft || !this.activeChannelId) return;
    this.status = "reconnecting";
    this.rebuild();
    const delay = RECONNECT_BACKOFF[Math.min(this.reconnectAttempt, RECONNECT_BACKOFF.length - 1)];
    this.reconnectAttempt += 1;
    this.clearReconnect();
    this.reconnectTimer = setTimeout(() => void this.attemptReconnect(), delay);
  }

  private async attemptReconnect() {
    if (this.manuallyLeft || !this.activeChannelId) return;
    let mint: JoinResponse;
    try {
      mint = await api.join(this.activeChannelId);
    } catch (err) {
      if (err instanceof ApiError && (err.code === "forbidden" || err.code === "blocked")) {
        // Access was revoked while we were away — stop cleanly, don't keep retrying.
        this.handleJoinError(err);
        await this.teardownRoom();
        return;
      }
      // Server unreachable — keep backing off.
      this.scheduleReconnect();
      return;
    }
    await this.teardownRoom();
    await this.connectWithToken(mint);
  }

  private clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  // --- access re-resolution (access.changed) ------------------------------

  /**
   * Re-mint the token for the active channel after an `access.changed` event. If the
   * member lost join access, disconnect cleanly; if their speak grant changed, apply
   * it (reconnecting only when the publish grant actually flipped). No-op otherwise,
   * so routine tree refreshes never cause an audible blip.
   */
  async reauthorize() {
    if (this.status !== "connected" || !this.activeChannelId) return;
    let mint: JoinResponse;
    try {
      mint = await api.join(this.activeChannelId);
    } catch (err) {
      if (err instanceof ApiError && (err.code === "forbidden" || err.code === "blocked")) {
        this.setPttActive(false);
        await this.teardownRoom();
        this.status = "idle";
        this.handleJoinError(err);
      }
      return;
    }
    if (mint.capability.canSpeak !== this.canSpeak) {
      // The publish grant changed — a fresh token + reconnect is the clean way to
      // change canPublish on the media session. This is also what lifts a staff mute:
      // the member gets a token that can publish again.
      await this.teardownRoom();
      await this.connectWithToken(mint);
      return;
    }
    // Grant unchanged, but the *reason* or the priority flag may have moved (e.g. a
    // rank gained priority speaker). Reflect that without an audible reconnect.
    if (
      mint.capability.priority !== this.priority ||
      mint.capability.mutedByStaff !== this.mutedByStaff ||
      mint.channel.transmitMode !== this.transmitMode
    ) {
      this.priority = mint.capability.priority;
      this.mutedByStaff = mint.capability.mutedByStaff;
      this.transmitMode = mint.channel.transmitMode;
      this.applyRemoteVolumes();
      this.rebuild();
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
    } else if (this.transmitMode === "single" && this.canSpeak && !this.muted && !this.deafened) {
      // Key-down on a one-at-a-time channel: refuse rather than talk over the holder.
      const blocker = floorBlockers(this.floor.values(), this.localFloorState())[0];
      if (blocker) {
        this.floorBlockedBy = blocker.displayName;
        this.transmitLockedOut = true;
        if (this.audio.tonesEnabled) playBusyTone();
      }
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
    const shouldTransmit =
      this.status === "connected" &&
      this.canSpeak &&
      this.pttActive &&
      !this.muted &&
      !this.deafened &&
      !this.transmitLockedOut &&
      !this.deviceMissing;

    if (shouldTransmit === this.transmitting) return;
    this.transmitting = shouldTransmit;
    this.transmitStartedAt = shouldTransmit ? Date.now() : 0;

    const mic = this.room?.localParticipant;
    if (mic) {
      void mic.setMicrophoneEnabled(shouldTransmit).catch(() => {
        this.deviceMissing = true;
        this.transmitting = false;
        this.rebuild();
      });
    }

    // Tell the room, so other clients can honour the floor and duck for priority.
    this.publishFloor(shouldTransmit ? "start" : "stop");
    // Our own transmission changes what we should be hearing (a priority key-up
    // silences or ducks everyone else), so re-apply receive gains here too.
    this.applyRemoteVolumes();

    if (shouldTransmit) {
      if (this.audio.tonesEnabled) playStartTone();
      this.startTransmitTimer();
    } else {
      if (this.audio.tonesEnabled) playEndTone();
      this.clearTransmitTimer();
    }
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
