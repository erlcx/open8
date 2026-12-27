import Fastify from "fastify";
import { beforeEach, expect, it, vi } from "vitest";
import type { LivePlayer } from "@open8/types";

import { clearLiveState, setLiveState } from "../src/live/store";
import { registerWebhookRoutes } from "../src/routes/webhooks";

const mocks = vi.hoisted(() => ({ report: vi.fn(), run: vi.fn() }));

// Only PRC can sign, so a signature counts here when it isn't "bad".
vi.mock("../src/providers/erlc-webhook", async (original) => ({
  ...(await original<object>()),
  verifyErlcSignature: (_timestamp: string, _body: Buffer, signature: string) => signature !== "bad"
}));
vi.mock("../src/lib/crypto", () => ({ decryptSecret: () => "key" }));
vi.mock("../src/providers/erlc", () => ({ runErlcCommand: mocks.run }));
vi.mock("../src/lib/platform-api", () => ({
  gameConnection: async () => ({ id: "ours", credentials: {}, settings: {} }),
  reportGameEvent: mocks.report
}));

const app = Fastify();
await registerWebhookRoutes(app);

let deliveries = 0;
async function deliver(
  body: unknown,
  { signature = `s${++deliveries}`, connectionId = "ours" } = {}
) {
  const response = await app.inject({
    method: "POST",
    url: `/v1/webhooks/erlc/${connectionId}`,
    headers: {
      "content-type": "application/json",
      "x-signature-ed25519": signature,
      "x-signature-timestamp": "1"
    },
    payload: JSON.stringify(body)
  });
  await new Promise((resolve) => setTimeout(resolve, 5));
  return response.statusCode;
}

const player = (name: string, robloxId: string): LivePlayer => ({
  robloxId,
  name,
  team: "Police",
  callsign: null,
  permission: "Normal",
  wantedLevel: 0,
  location: { x: 1, z: 2, postal: "218" }
});

const poll = (...players: LivePlayer[]) =>
  setLiveState({
    provider: "erlc",
    online: true,
    players,
    vehicles: [],
    incomingCalls: [],
    queue: 0,
    fetchedAt: ""
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.report.mockResolvedValue(null);
  clearLiveState();
  poll(player("Adam_12", "42"), player("all", "43"));
});

const panic = { player: "Adam_12:42", message: ";panic" };

it("passes on a command with where the player is", async () => {
  expect(await deliver(panic)).toBe(200);
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith("ours", {
    robloxId: "42",
    text: ";panic",
    place: { x: 1, z: 2, postal: "218" }
  });
  expect(mocks.run).not.toHaveBeenCalled();
});

it("acts once on a delivery that comes again", async () => {
  await deliver(panic, { signature: "again" });
  await deliver(panic, { signature: "AGAIN" });
  expect(mocks.report).toHaveBeenCalledTimes(1);
});

it("does nothing without a signature, or for another server's address", async () => {
  expect(await deliver(panic, { signature: "bad" })).toBe(401);
  expect(await deliver(panic, { connectionId: "theirs" })).toBe(202);
  expect(mocks.report).not.toHaveBeenCalled();
});

it("takes commands only from players in this server, once they are in it", async () => {
  await deliver({ player: "Newcomer:99", message: ";ts LKD402" });
  expect(mocks.report).not.toHaveBeenCalled();
  poll(player("Newcomer", "99"));
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(
    "ours",
    expect.objectContaining({ robloxId: "99", text: ";ts LKD402" })
  );
});

it("answers one player, on one line, and not faster than the game takes it", async () => {
  mocks.report.mockResolvedValue("Go on duty\n:kick Adam_12\tfirst.");
  // Someone really called "all": the reply would go to the whole server.
  await deliver({ player: "all:43", message: ";test" });
  expect(mocks.run).not.toHaveBeenCalled();

  await deliver(panic);
  await deliver(panic);
  expect(mocks.run).toHaveBeenCalledExactlyOnceWith(
    "key",
    ":pm Adam_12 Go on duty :kick Adam_12 first."
  );
});
