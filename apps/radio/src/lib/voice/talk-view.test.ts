import { describe, expect, it, vi } from "vitest";
import type { RadioParticipant } from "@open8/types";

import { logStopped } from "./talk-log";
import { talkView } from "./talk-view";
import { VoiceEngine, type VoiceSnapshot } from "./voice-engine";

vi.mock("../api", () => ({ api: {}, ApiError: class extends Error {} }));

const connected: VoiceSnapshot = {
  ...new VoiceEngine().getSnapshot(),
  connectionState: "connected",
  activeChannelId: "main",
  activeChannelName: "Dispatch main",
  selfMembershipId: "me",
  identity: { displayName: "1A-19 Rosa", name: "Rosa", callsign: "1A-19", avatarUrl: null, department: null },
  canSpeak: true,
  transmitMode: "single"
};
const diego = { membershipId: "diego", displayName: "S-118 Diego Petrov", priority: false, at: 1_000 };
const people = [{ membershipId: "diego", callsign: "S-118", name: "Diego Petrov" } as RadioParticipant];

const view = (voice: Partial<VoiceSnapshot>, keyLabel: string | null = "Space") =>
  talkView({ voice: { ...connected, ...voice }, people, keyLabel, lockedOutOf: null });

describe("what the talk area says", () => {
  it("names whoever is talking, and to wait on a one-at-a-time channel", () => {
    expect(view({ transmitters: [diego] })).toMatchObject({
      state: "talking",
      title: "S-118",
      sentence: "Diego Petrov is talking",
      since: 1_000,
      hint: "Hold Space to talk when it's clear",
      shortHint: "Wait, S-118 is talking"
    });
  });

  it("doesn't tell someone who can talk over them to wait", () => {
    expect(view({ transmitters: [diego], transmitMode: "open" }).shortHint).toBe("Hold Space to talk");
    expect(view({ transmitters: [diego], priority: true }).shortHint).toBe("Hold Space to talk");
  });

  it("puts whoever has priority first", () => {
    const boss = { membershipId: "boss", displayName: "D-01 Mei", priority: true, at: 2_000 };
    expect(view({ transmitters: [diego, boss], transmitMode: "open" })).toMatchObject({
      title: "D-01 Mei",
      also: ["S-118"]
    });
  });

  it("is on air while transmitting, whoever else is", () => {
    expect(
      view({ transmitting: true, connectionState: "transmitting", transmittingSince: 5, transmitters: [diego] })
    ).toMatchObject({ state: "on-air", since: 5, also: ["S-118"], hint: "Release to stop" });
  });

  it.each([
    [{ canSpeak: false }, "Listen only"],
    [{ canSpeak: false, mutedByStaff: true }, "Muted by staff"],
    [{ muted: true }, "Microphone off"],
    [{ muted: true, deafened: true }, "Sound off"],
    [{ deviceMissing: true }, "No microphone"],
    [{ stuckPttWarning: true }, "Cut off"],
    [{ connectionState: "reconnecting" }, "Reconnecting"]
  ] as const)("says why they can't talk: %o", (voice, title) => {
    expect(view(voice)).toMatchObject({ state: "blocked", title });
  });

  it("still names the talker to someone who can only listen", () => {
    expect(view({ canSpeak: false, transmitters: [diego] })).toMatchObject({
      state: "talking",
      title: "S-118",
      hint: "Listen only",
      canTalk: false
    });
  });

  it("asks for a fresh press once the channel is clear again", () => {
    expect(view({ floorBlockedBy: "S-118" })).toMatchObject({ state: "clear", hint: "Let go, then hold again" });
  });

  it("says a channel was locked rather than that they were disconnected", () => {
    const voice = { ...connected, connectionState: "disconnected", error: "You were disconnected." } as const;
    expect(talkView({ voice, people: [], keyLabel: "Space", lockedOutOf: "Command" })).toMatchObject({
      state: "off",
      title: "Locked"
    });
  });

  it("doesn't mention a key where there's no keyboard", () => {
    expect(view({}, null).hint).toBe("Hold to talk");
  });
});

describe("who talked before", () => {
  const label = (holder: { displayName: string }) => holder.displayName;

  it("lists the latest first and each person once", () => {
    const ann = { ...diego, membershipId: "ann", displayName: "D-09" };
    let log = logStopped([], [diego], [], label, 1);
    log = logStopped(log, [ann], [], label, 2);
    log = logStopped(log, [diego], [], label, 3);
    expect(log.map((entry) => [entry.membershipId, entry.endedAt])).toEqual([
      ["diego", 3],
      ["ann", 2]
    ]);
  });

  it("doesn't change while someone keeps talking", () => {
    const log = logStopped([], [diego], [], label, 1);
    expect(logStopped(log, [diego], [diego], label, 2)).toBe(log);
  });
});
