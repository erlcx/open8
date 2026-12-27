import { describe, expect, it } from "vitest";

import {
  DUCK_VOLUME,
  floorBlocker,
  floorGain,
  floorHolder,
  LISTEN_VOLUME,
  listenGain,
  type FloorHolder
} from "./floor";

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

const IDLE = { membershipId: "me", priority: false, transmitting: false, transmitStartedAt: 0 };
const IDLE_PRIORITY = { membershipId: "me", priority: true, transmitting: false, transmitStartedAt: 0 };

describe("floorBlocker", () => {
  const talking = (membershipId: string, transmitStartedAt: number, priority = false) => ({
    membershipId,
    priority,
    transmitting: true,
    transmitStartedAt
  });

  it("refuses a key-up while anyone is talking", () => {
    expect(floorBlocker([holder("a", 100)], IDLE)?.membershipId).toBe("a");
    expect(floorBlocker([], IDLE)).toBeNull();
  });

  it("lets priority key up over normal traffic, but not over other priority traffic", () => {
    expect(floorBlocker([holder("a", 100)], IDLE_PRIORITY)).toBeNull();
    expect(floorBlocker([holder("a", 100, true)], IDLE_PRIORITY)?.membershipId).toBe("a");
  });

  it("cuts a normal transmission when a priority speaker keys up, never the reverse", () => {
    expect(floorBlocker([holder("a", 9_000, true)], talking("me", 50))).not.toBeNull();
    expect(floorBlocker([holder("a", 50)], talking("me", 9_000, true))).toBeNull();
  });

  it("keeps the floor with whoever keyed up first", () => {
    expect(floorBlocker([holder("a", 5_000)], talking("me", 50))).toBeNull();
    expect(floorBlocker([holder("a", 50)], talking("me", 5_000))?.membershipId).toBe("a");
  });

  it("gives simultaneous key-ups exactly one winner, the same for everyone", () => {
    // Each of them started before hearing the other.
    const seenByA = floorBlocker([holder("b", 180)], talking("a", 100));
    const seenByB = floorBlocker([holder("a", 170)], talking("b", 90));
    const seenByListener = floorHolder([holder("b", 130), holder("a", 140)]);
    expect(seenByA).toBeNull();
    expect(seenByB?.membershipId).toBe("a");
    expect(seenByListener?.membershipId).toBe("a");
  });
});

describe("floorHolder", () => {
  it("is null when nobody is transmitting", () => {
    expect(floorHolder([])).toBeNull();
  });

  it("prefers priority over an earlier key-up", () => {
    expect(floorHolder([holder("early", 100), holder("prio", 5_000, true)])?.membershipId).toBe("prio");
  });

  it("falls back to the earliest key-up among equals", () => {
    expect(floorHolder([holder("a-late", 5_000), holder("early", 100)])?.membershipId).toBe("early");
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
    const local = { membershipId: "me", priority: true, transmitting: true, transmitStartedAt: 50 };
    const floor = floorOf(holder("a", 100));
    expect(floorGain("a", floor, local, mode)).toBe(0);
  });

  it("still plays the holder when they outrank our own transmission", () => {
    const local = { membershipId: "me", priority: false, transmitting: true, transmitStartedAt: 150 };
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
    const local = { membershipId: "me", priority: true, transmitting: true, transmitStartedAt: 50 };
    const floor = floorOf(holder("other", 100));
    expect(floorGain("other", floor, local, mode)).toBe(DUCK_VOLUME);
  });

  it("does not duck anyone when our own priority transmission has ended", () => {
    const floor = floorOf(holder("other", 100));
    expect(floorGain("other", floor, IDLE_PRIORITY, mode)).toBe(1);
  });
});

describe("listenGain", () => {
  it("lowers the other channels while their own is in use, except someone calling for help", () => {
    expect(listenGain(false, false)).toBe(1);
    expect(listenGain(true, false)).toBe(LISTEN_VOLUME);
    expect(listenGain(true, true)).toBe(1);
  });
});
