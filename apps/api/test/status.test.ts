import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { internalSecret } from "@openten8/service-config";
import type { StatusCheck } from "@openten8/types";
import { afterAll, beforeAll, expect, it } from "vitest";

import { startApi, type TestApi } from "./harness";

let api: TestApi;
let services: Server;

/** What each stand-in service answers; tests change it as they go. */
const answers: Record<string, { status: number; body: object }> = {};
const healthy = { status: 200, body: { missing: [], problem: null } };

beforeAll(async () => {
  services = createServer((request, response) => {
    const livekit = request.url?.startsWith("/twirp/");
    const { status, body } =
      !livekit && request.headers["x-internal-secret"] !== internalSecret
        ? { status: 401, body: {} }
        : (answers[livekit ? "livekit" : (request.url ?? "")] ?? healthy);
    response
      .writeHead(status, { "content-type": "application/json" })
      .end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => services.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(services.address() as AddressInfo).port}`;
  process.env.CDN_SERVICE_URL = `${url}/cdn`;
  process.env.BOT_SERVICE_URL = `${url}/bot`;
  process.env.INTEGRATIONS_SERVICE_URL = `${url}/game`;
  process.env.LIVEKIT_HOST_URL = url;

  api = await startApi();
  await api.signUp("owner");
  await api.must("owner", "POST", "/v1/community", { name: "Test County" });
});

afterAll(async () => {
  await api?.stop();
  services?.close();
});

async function check(key: StatusCheck["key"]) {
  const { checks } = (await api.must("owner", "GET", "/v1/status")) as { checks: StatusCheck[] };
  return checks.find((entry) => entry.key === key);
}

it("reports working services, and the setting account linking still needs", async () => {
  for (const key of ["database", "sign_in", "images", "radio"] as const) {
    expect(await check(key)).toEqual({ key, status: "ok", missing: [], message: null });
  }
  expect(await check("discord")).toMatchObject({
    status: "not_set_up",
    missing: ["DISCORD_CLIENT_SECRET"]
  });
});

it("passes on what a service says is wrong", async () => {
  answers["/cdn/v1/internal/status"] = {
    status: 200,
    body: { missing: [], problem: "The bucket named in S3_BUCKET doesn't exist." }
  };
  answers["/bot/internal/status"] = {
    status: 200,
    body: { missing: ["DISCORD_BOT_TOKEN"], problem: null }
  };
  expect(await check("images")).toMatchObject({ status: "error", message: expect.stringContaining("S3_BUCKET") });
  expect((await check("discord"))?.missing).toEqual(["DISCORD_BOT_TOKEN", "DISCORD_CLIENT_SECRET"]);

  answers["/bot/internal/status"] = {
    status: 200,
    body: { missing: [], problem: "Discord rejected DISCORD_BOT_TOKEN." }
  };
  expect(await check("discord")).toMatchObject({
    status: "error",
    missing: ["DISCORD_CLIENT_SECRET"],
    message: expect.stringContaining("DISCORD_BOT_TOKEN")
  });

  // Secrets that don't match, and rejected voice credentials.
  answers["/bot/internal/status"] = { status: 401, body: {} };
  answers.livekit = { status: 401, body: { code: "unauthenticated", msg: "invalid token" } };
  expect(await check("discord")).toMatchObject({ status: "error", message: expect.stringContaining("OPENTEN8_SECRET") });
  expect(await check("radio")).toMatchObject({ status: "error", message: expect.stringContaining("LIVEKIT_API_KEY") });
});

it("follows the game server connection", async () => {
  expect(await check("game_server")).toMatchObject({ status: "not_set_up", missing: [] });

  const { db, schema } = await import("@openten8/db");
  await db.insert(schema.gameConnections).values({
    status: "connected",
    credentials: { ciphertext: "x", iv: "x", authTag: "x" }
  });
  expect(await check("game_server")).toMatchObject({ status: "ok" });

  await db.update(schema.gameConnections).set({ status: "error", lastError: "Key rejected" });
  expect(await check("game_server")).toMatchObject({ status: "error", message: "Key rejected" });
});

it("leaves out products that are turned off", async () => {
  await api.must("owner", "PATCH", "/v1/community", { cadEnabled: false, radioEnabled: false });
  expect(await check("game_server")).toMatchObject({ status: "off" });
  expect(await check("radio")).toMatchObject({ status: "off" });
  await api.must("owner", "PATCH", "/v1/community", { cadEnabled: true, radioEnabled: true });
});

it("says when nothing answers", async () => {
  services.closeAllConnections();
  await new Promise((resolve) => services.close(resolve));
  for (const key of ["images", "discord", "game_server", "radio"] as const) {
    expect((await check(key))?.status, key).toBe("unreachable");
  }
});
