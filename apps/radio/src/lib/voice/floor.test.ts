import { describe, expect, it } from "vitest";

import { DUCK_VOLUME, floorBlockers, floorGain, floorHolder, type FloorHolder } from "./floor";

function holder(
  membershipId: string,
  at: number,
  priority = false
): FloorHolder {
  return { membershipId, displayName: membershipId, priority, at };
}

function floorOf(...holders: FloorHolder[]): Map<string, FloorHolder> {
  return new Map(holders.map((h) => [h.membershipId, h]));
}

const IDLE = { priority: false, transmitting: false, transmitStartedAt: 0 };
const IDLE_PRIORITY = { priority: true, transmitting: false, transmitStartedAt: 0 };

describe("floorBlockers", () => {
  it("treats anyone keyed up as a blocker when we aren't transmitting", () => {
    const blockers = floorBlockers([holder("a", 100)], IDLE);
    expect(blockers.map((h) => h.membershipId)).toEqual(["a"]);
  });

  it("lets a priority speaker through a non-priority transmission", () => {
    const local = { priority: false, transmitting: true, transmitStartedAt: 50 };
    expect(floorBlockers([holder("a", 100, true)], local)).toHaveLength(1);
  });

  it("does not let a non-priority speaker take the floor from a priority one", () => {
    const local = { priority: true, transmitting: true, transmitStartedAt: 100 };
    expect(floorBlockers([holder("a", 50)], local)).toHaveLength(0);
  });

  it("gives the floor to whoever keyed up first between equal speakers", () => {
    const early = { priority: true, transmitting: true, transmitStartedAt: 50 };
    const late = { priority: true, transmitting: true, transmitStartedAt: 150 };
    // Two priority speakers pressing together must not cut each other off: exactly
    // one of them sees the other as a blocker.
    expect(floorBlockers([holder("a", 100, true)], early)).toHaveLength(0);
    expect(floorBlockers([holder("a", 100, true)], late)).toHaveLength(1);
  });

  it("orders blockers by who keyed up first", () => {
    const blockers = floorBlockers([holder("late", 200), holder("early", 100)], IDLE);
    expect(blockers.map((h) => h.membershipId)).toEqual(["early", "late"]);
  });
});

describe("floorHolder", () => {
  it("is null when nobody is transmitting", () => {
    expect(floorHolder([])).toBeNull();
  });

  it("prefers priority over an earlier key-up", () => {
    expect(floorHolder([holder("early", 100), holder("prio", 200, true)])?.membershipId).toBe("prio");
  });

  it("falls back to the earliest key-up among equals", () => {
    expect(floorHolder([holder("late", 200), holder("early", 100)])?.membershipId).toBe("early");
  });
});

describe("floorGain on a single channel", () => {
  const mode = "single" as const;

  it("passes everyone through when nobody is keyed up", () => {
    expect(floorGain("a", floorOf(), IDLE, mode)).toBe(1);
  });

  it("silences everyone but the floor holder", () => {
    const floor = floorOf(holder("a", 100), holder("b", 200));
    expect(floorGain("a", floor, IDLE, mode)).toBe(1);
    expect(floorGain("b", floor, IDLE, mode)).toBe(0);
  });

  it("silences every remote while we hold the floor ourselves", () => {
    const local = { priority: true, transmitting: true, transmitStartedAt: 50 };
    const floor = floorOf(holder("a", 100));
    expect(floorGain("a", floor, local, mode)).toBe(0);
  });

  it("still plays the holder when they outrank our own transmission", () => {
    const local = { priority: false, transmitting: true, transmitStartedAt: 150 };
    const floor = floorOf(holder("a", 100, true));
    expect(floorGain("a", floor, local, mode)).toBe(1);
  });
});

describe("floorGain on an open channel", () => {
  const mode = "open" as const;

  it("leaves everyone at full volume with no priority speaker", () => {
    const floor = floorOf(holder("a", 100), holder("b", 200));
    expect(floorGain("a", floor, IDLE, mode)).toBe(1);
    expect(floorGain("b", floor, IDLE, mode)).toBe(1);
  });

  it("ducks non-priority speakers under a remote priority speaker", () => {
    const floor = floorOf(holder("prio", 100, true), holder("other", 200));
    expect(floorGain("prio", floor, IDLE, mode)).toBe(1);
    expect(floorGain("other", floor, IDLE, mode)).toBe(DUCK_VOLUME);
  });

  it("ducks everyone else while we transmit with priority", () => {
    const local = { priority: true, transmitting: true, transmitStartedAt: 50 };
    const floor = floorOf(holder("other", 100));
    expect(floorGain("other", floor, local, mode)).toBe(DUCK_VOLUME);
  });

  it("does not duck anyone when our own priority transmission has ended", () => {
    const floor = floorOf(holder("other", 100));
    expect(floorGain("other", floor, IDLE_PRIORITY, mode)).toBe(1);
  });
});
