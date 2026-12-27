import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { internalSecret } from "@open8/service-config";
import type { DiscordSyncPreviewServer } from "@open8/types";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { startApi, type TestApi } from "./harness";

const GUILD = "guild-1";
const OFFICER = "role-officer";
const VIP = "role-vip";
const roles = [
  { id: OFFICER, name: "Officer", color: 0, position: 2 },
  { id: VIP, name: "VIP", color: 0, position: 1 }
];

/** Who is in the Discord server, and the roles they hold there. */
const guild = new Map<string, { nick: string | null; roles: string[] }>();
/** Discord users the bot can't change, like one with a higher role than its own. */
const untouchable = new Set<string>();

const change = (userId: string, update: (held: string[]) => string[]) => {
  if (untouchable.has(userId)) throw new Error("Missing Permissions");
  const member = guild.get(userId)!;
  member.roles = update(member.roles);
};

// The bot's own sync code runs against this stand-in for Discord.
vi.mock("../../bot/src/discord/rest", () => ({
  DiscordNotConfiguredError: class extends Error {},
  getGuildMembers: async () => guild,
  getGuildMember: async (_guild: string, userId: string) => guild.get(userId) ?? null,
  getGuildRoles: async () => roles,
  addGuildMemberRole: async (_guild: string, userId: string, roleId: string) =>
    change(userId, (held) => [...held, roleId]),
  removeGuildMemberRole: async (_guild: string, userId: string, roleId: string) =>
    change(userId, (held) => held.filter((id) => id !== roleId)),
  setGuildMemberNickname: async () => {}
}));

let api: TestApi;
let bot: Server;
let sync: typeof import("../../bot/src/sync/reconcile");
let connectionId: string;
let officerRankId: string;
const memberIds: Record<string, string> = {};
/** The run a request to the bot started. */
let run: Promise<unknown> = Promise.resolve();

beforeAll(async () => {
  bot = createServer(async (request, response) => {
    const send = (status: number, body: object) =>
      response
        .writeHead(status, { "content-type": "application/json" })
        .end(JSON.stringify(body));
    switch (request.url) {
      case `/internal/guild/${GUILD}/roles`:
        return send(200, { roles });
      case "/internal/sync/community/preview":
        return send(200, { servers: await sync.previewCommunity() });
      case "/internal/sync/community":
        run = sync.reconcileCommunity();
        return send(202, { ok: true });
      default:
        return send(200, {});
    }
  });
  await new Promise<void>((resolve) => bot.listen(0, "127.0.0.1", resolve));
  process.env.BOT_SERVICE_URL = `http://127.0.0.1:${(bot.address() as AddressInfo).port}`;

  api = await startApi();
  process.env.API_SERVICE_URL = await api.app.listen({ port: 0, host: "127.0.0.1" });
  sync = await import("../../bot/src/sync/reconcile");

  await api.signUp("owner");
  await api.must("owner", "POST", "/v1/community", { name: "Test County", accessMode: "public" });
  const { rank } = await api.must("owner", "POST", "/v1/ranks", { name: "Officer", permissions: [] });
  officerRankId = rank.id;

  const { db, schema } = await import("@open8/db");
  const { eq } = await import("drizzle-orm");
  for (const name of ["ranked", "discord-only", "stuck"]) {
    await api.signUp(name);
    memberIds[name] = (await api.must(name, "POST", "/v1/join")).member.id;
    await db
      .update(schema.platformAccounts)
      .set({ discordUserId: `discord-${name}`, discordUsername: name })
      .where(eq(schema.platformAccounts.userId, `roblox-${name}`));
  }
  await api.must("owner", "POST", `/v1/ranks/${officerRankId}/members/${memberIds.ranked}`);
  const [connection] = await db
    .insert(schema.discordConnections)
    .values({ guildId: GUILD, guildName: "Test Discord", botPermissionsOk: true })
    .returning();
  connectionId = connection.id;
});

beforeEach(() => {
  untouchable.clear();
  guild.clear();
  guild.set("discord-ranked", { nick: null, roles: [] });
  guild.set("discord-discord-only", { nick: null, roles: [OFFICER, VIP] });
  guild.set("discord-stuck", { nick: null, roles: [OFFICER] });
});

afterAll(async () => {
  await api?.stop();
  bot?.close();
});

const held = (name: string) => guild.get(`discord-${name}`)!.roles;
const map = (discordRoleId: string) =>
  api.must("owner", "POST", "/v1/discord/mappings", {
    connectionId,
    targets: [{ subjectType: "rank", subjectId: officerRankId, direction: "exact" }],
    discordRoleIds: [discordRoleId]
  });
const listMappings = async () =>
  (await api.must("owner", "GET", "/v1/discord/mappings")).mappings as {
    id: string;
    discordRoleId: string;
    applied: boolean;
  }[];

async function preview() {
  const { servers } = await api.must("owner", "POST", "/v1/discord/resync/preview");
  return (servers as DiscordSyncPreviewServer[])[0];
}

async function confirm(mappingIds: string[]) {
  await api.must("owner", "POST", "/v1/discord/resync", { mappingIds });
  await run;
}

it("changes nobody's roles until staff confirm what the preview shows", async () => {
  await map(OFFICER);
  expect(await listMappings()).toMatchObject([{ applied: false }]);

  // Neither saving it nor syncing one member, as a promotion would, puts it into effect.
  await sync.reconcileMember(memberIds["discord-only"]);
  expect(held("discord-only")).toEqual([OFFICER, VIP]);

  const shown = await preview();
  expect(shown.roles).toEqual([
    { id: OFFICER, name: "Officer", gains: ["ranked"], loses: ["discord-only", "stuck"] }
  ]);
  expect(held("discord-only")).toEqual([OFFICER, VIP]);

  await confirm(shown.mappingIds);
  expect(held("ranked")).toEqual([OFFICER]);
  expect(held("discord-only")).toEqual([VIP]);
  expect(await listMappings()).toMatchObject([{ applied: true }]);
});

it("leaves mappings that weren't in the preview for the next one", async () => {
  await map(VIP);
  await confirm([]);
  expect(held("discord-only")).toEqual([VIP]);
  expect((await listMappings()).map(({ discordRoleId, applied }) => [discordRoleId, applied])).toEqual(
    expect.arrayContaining([
      [OFFICER, true],
      [VIP, false]
    ])
  );
});

it("carries on past a member it can't change, and says how many failed", async () => {
  untouchable.add("discord-stuck");
  await confirm([]);
  expect(held("ranked")).toEqual([OFFICER]);
  expect(held("discord-only")).toEqual([VIP]);

  const { events } = await api.must("owner", "GET", "/v1/discord/events");
  expect(events[0]).toMatchObject({
    kind: "community_resync",
    status: "error",
    detail: "Synced 2 of 3 linked members",
    error: expect.stringContaining("1 of 3 linked members failed")
  });
});

it("takes back the roles a deleted mapping gave, and only those", async () => {
  guild.get("discord-ranked")!.roles = [OFFICER, VIP];
  for (const mapping of await listMappings()) {
    await api.must("owner", "DELETE", `/v1/discord/mappings/${mapping.id}`);
  }
  expect((await preview()).roles).toMatchObject([{ id: OFFICER, gains: [], loses: ["ranked"] }]);
  await confirm([]);
  expect(held("ranked")).toEqual([VIP]);
  // Nobody was given this one by a sync, so it stays.
  expect(held("discord-only")).toEqual([OFFICER, VIP]);
});

it("takes the synced roles off a Discord account that gets unlinked", async () => {
  await map(OFFICER);
  await confirm((await preview()).mappingIds);
  expect(held("ranked")).toEqual([OFFICER]);

  const internal = async (url: string, payload: object) => {
    const response = await api.app.inject({
      method: "POST",
      url,
      headers: { "x-internal-secret": internalSecret },
      payload
    });
    return response.json();
  };
  const { session } = await internal("/internal/auth/login", {
    profile: { id: "roblox-ranked", name: "ranked" }
  });
  const { accountId, unlinkedDiscordUserId } = await internal("/internal/auth/discord-link", {
    token: session.token,
    disconnect: true
  });
  expect(unlinkedDiscordUserId).toBe("discord-ranked");
  await sync.reconcileAccount(accountId, unlinkedDiscordUserId);
  expect(held("ranked")).toEqual([]);
});

it("needs a preview, and permission to manage Discord", async () => {
  expect((await api.call("owner", "POST", "/v1/discord/resync", {})).status).toBe(400);
  for (const path of ["/v1/discord/resync", "/v1/discord/resync/preview"]) {
    expect((await api.call("ranked", "POST", path, { mappingIds: [] })).status).toBe(403);
  }
});
