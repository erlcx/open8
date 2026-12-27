import { expect, it } from "vitest";

import { eventShape, readChatCommand } from "../src/providers/erlc-webhook";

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
});

it("leaves other events alone", () => {
  expect(readChatCommand({ event: "EmergencyCall", Caller: 168691872, Description: "help" })).toBeNull();
  expect(readChatCommand(null)).toBeNull();
});

it("describes an event without what was in it", () => {
  expect(eventShape({ data: { text: "secret", ids: [1, 2] } })).toEqual({
    data: { text: "string", ids: ["number"] }
  });
});
