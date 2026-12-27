import {
  RemoteParticipant,
  RoomEvent,
  Track,
  type Participant,
  type Room
} from "livekit-client";

import type { FloorHolder } from "./floor";

/** LiveKit data-channel topic announcing key-ups: the text "start" or "stop". */
export const FLOOR_TOPIC = "open8.floor";

/** The parts of the API-signed token metadata that decide who gets the floor. */
interface ParticipantAccess {
  canSpeak: boolean;
  priority: boolean;
  mutedByStaff: boolean;
}

export function accessOf(participant: Participant): ParticipantAccess {
  return JSON.parse(participant.metadata || "{}") as ParticipantAccess;
}

/**
 * The hearing half of being connected to a channel, the same for the one they're on and the
 * ones they listen to: plays what comes in, and keeps track of who is keyed up. Who is
 * talking comes from LiveKit and their priority from the metadata the API signed into their
 * token, so nobody can claim either for themselves.
 */
export class Receiver {
  /** Remote participants currently keyed up. */
  readonly floor = new Map<string, FloorHolder>();
  /** Audio elements created by attaching remote tracks. */
  private elements = new Set<HTMLMediaElement>();

  /** `onChange` runs whenever who is keyed up or who can be heard may have changed. */
  constructor(
    readonly room: Room,
    private readonly onChange: () => void
  ) {
    room.on(RoomEvent.TrackSubscribed, (track) => {
      // LiveKit never plays subscribed audio on its own — every remote track must
      // be attached to a media element, or the room is silent.
      if (track.kind === Track.Kind.Audio) {
        const element = track.attach();
        this.elements.add(element);
        document.body.appendChild(element);
      }
      this.onChange();
    });
    room.on(RoomEvent.TrackUnsubscribed, (track) => {
      for (const element of track.detach()) {
        element.remove();
        this.elements.delete(element);
      }
    });
    room.on(RoomEvent.ParticipantConnected, () => this.onChange());
    room.on(RoomEvent.ParticipantDisconnected, (participant) => this.setKeyed(participant, false));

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
      }
    };
    room.on(RoomEvent.ParticipantMetadataChanged, onAccessChanged);
    room.on(RoomEvent.ParticipantPermissionsChanged, onAccessChanged);
  }

  /** Read who is keyed up from scratch, for whatever happened before we could listen. */
  sync() {
    for (const participant of this.room.remoteParticipants.values()) {
      this.setKeyed(participant, participant.isMicrophoneEnabled);
    }
    this.onChange();
  }

  setVolumes(volumeOf: (membershipId: string) => number) {
    for (const participant of this.room.remoteParticipants.values()) {
      participant.setVolume(volumeOf(participant.identity), Track.Source.Microphone);
    }
  }

  async close() {
    // Listeners are gone by the time disconnect unsubscribes tracks, so the
    // per-track detach handler never fires here — sweep the elements ourselves.
    this.room.removeAllListeners();
    for (const element of this.elements) element.remove();
    this.elements.clear();
    this.floor.clear();
    await this.room.disconnect().catch(() => {});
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
    this.onChange();
  }
}
