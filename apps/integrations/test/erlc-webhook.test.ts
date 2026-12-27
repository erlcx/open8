import { expect, it } from "vitest";
import type { LiveServerState } from "@open8/types";

import {
  applyErlcEvent,
  eventShape,
  eventsIn,
  readChatCommand,
  verifyErlcSignature
} from "../src/providers/erlc-webhook";

it("finds the message and who typed it wherever they are", () => {
  const expected = { robloxId: "168691872", name: "Adam_12", text: ";ts LKD402" };
  expect(readChatCommand({ Player: "Adam_12:168691872", Message: ";ts LKD402" })).toEqual(expected);
  expect(
    readChatCommand({ event: "Chat", data: { sender: "Adam_12:168691872", content: " ;ts LKD402" } })
  ).toEqual(expected);
  expect(readChatCommand({ data: { playerId: 168691872, text: ";panic" } })).toEqual({
    robloxId: "168691872",
    name: null,
    text: ";panic"
  });
});

it("doesn't take a player from the message itself", () => {
  expect(readChatCommand({ message: ";ts Someone:42" })).toBeNull();
  expect(
    readChatCommand({ message: ";ts Someone:42", player: "Adam_12:168691872" })?.robloxId
  ).toBe("168691872");
  // The message again, in pieces.
  const pieces = { message: ";ts Someone:42", args: ["Someone:42"] };
  expect(readChatCommand(pieces)).toBeNull();
  expect(readChatCommand({ ...pieces, player: "Adam_12:168691872" })?.robloxId).toBe("168691872");
});

it("doesn't guess between two players", () => {
  expect(
    readChatCommand({ player: "Adam_12:168691872", owner: "Someone:42", message: ";panic" })
  ).toBeNull();
  expect(
    readChatCommand({ playerId: 168691872, player: "Someone:42", message: ";panic" })
  ).toBeNull();
});

it("leaves other events alone", () => {
  expect(readChatCommand({ event: "EmergencyCall", Caller: 168691872, Description: "help" })).toBeNull();
  expect(readChatCommand(null)).toBeNull();
});

it("takes several events from one delivery", () => {
  expect(eventsIn({ a: 1 })).toEqual([{ a: 1 }]);
  expect(eventsIn([{ a: 1 }, { b: 2 }])).toEqual([{ a: 1 }, { b: 2 }]);
  expect(eventsIn({ events: [{ a: 1 }] })).toEqual([{ a: 1 }]);
});

it("describes an event without what was in it", () => {
  expect(eventShape({ data: { text: "secret", ids: [1, 2] } })).toEqual({
    data: { text: "string", ids: ["number"] }
  });
});

const call = {
  Team: "Police",
  Caller: 168691872,
  Position: [120, -45],
  StartedAt: 1766812345,
  CallNumber: 7,
  Description: "robbery"
};

const live = (playerId: string): LiveServerState => ({
  provider: "erlc",
  online: true,
  players: [
    {
      robloxId: playerId,
      name: "Adam_12",
      team: "Civilian",
      callsign: null,
      permission: "Normal",
      wantedLevel: 0,
      location: null
    }
  ],
  vehicles: [],
  incomingCalls: [],
  queue: 0,
  fetchedAt: ""
});

it("adds a 911 call from someone in the server, once", () => {
  const added = applyErlcEvent(live("168691872"), { event: "EmergencyCall", data: call });
  expect(added?.incomingCalls).toMatchObject([
    { externalId: "7-1766812345", team: "Police", description: "robbery" }
  ]);
  const state = { ...live("168691872"), incomingCalls: added!.incomingCalls! };
  expect(applyErlcEvent(state, call)).toBeNull();
});

it("ignores a 911 call from another server", () => {
  expect(applyErlcEvent(live("42"), call)).toBeNull();
});

it("refuses a signature written another way", () => {
  const now = String(Math.floor(Date.now() / 1000));
  for (const signature of ["", "zz", "ab".repeat(63), `${"ab".repeat(64)}zz`, "ab".repeat(64)]) {
    expect(verifyErlcSignature(now, Buffer.from("{}"), signature)).toBe(false);
  }
});
