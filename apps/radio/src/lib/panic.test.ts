import { describe, expect, it } from "vitest";
import type { PanicAlert } from "@open8/types";

import { panicRings } from "./panic";

const alert = (given: Partial<PanicAlert> = {}): PanicAlert => ({
  id: "p",
  membershipId: "officer",
  callsign: "S-118",
  name: "Diego Petrov",
  channelId: "main",
  channelName: "Dispatch main",
  raisedAt: "2026-12-27T10:00:00.000Z",
  acknowledgedAt: null,
  acknowledgedByName: null,
  ...given
});
const me = { membershipId: "me", channelIds: ["main"], deafened: false };

describe("the panic alarm", () => {
  it("sounds on the channel the call came from, and nowhere else", () => {
    expect(panicRings([alert()], me)).toBe(true);
    expect(panicRings([alert()], { ...me, channelIds: ["tac"] })).toBe(false);
    expect(panicRings([alert({ channelId: null })], { ...me, channelIds: [] })).toBe(false);
  });

  it("sounds for a channel they only listen to", () => {
    expect(panicRings([alert()], { ...me, channelIds: ["tac", "main"] })).toBe(true);
  });

  it("stops when it's answered, but not for another one that isn't", () => {
    const answered = alert({ acknowledgedAt: "2026-12-27T10:00:30.000Z" });
    expect(panicRings([answered], me)).toBe(false);
    expect(panicRings([answered, alert({ id: "q", membershipId: "medic" })], me)).toBe(true);
  });

  it("doesn't sound for the caller, or with the sound off", () => {
    expect(panicRings([alert()], { ...me, membershipId: "officer" })).toBe(false);
    expect(panicRings([alert()], { ...me, deafened: true })).toBe(false);
  });
});
