import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { PermissionKey } from "@open8/permissions";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { addDays, dayAt } from "../src/lib/days";
import { startApi, type TestApi } from "./harness";
import { createWorld, type World } from "./world";

let api: TestApi;
let world: World;
const ids = {} as Record<"captain" | "marshal" | "patroller" | "firefighter" | "both", string>;

/** What the bot was asked to send. */
const messages: { userId?: string; embeds: { title: string; description: string }[] }[] = [];
const bot = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    if (request.url === "/internal/message") messages.push(JSON.parse(body));
    response.writeHead(200, { "content-type": "application/json" }).end("{}");
  });
});

/**
 * `captain` manages warnings in Patrol and `marshal` in the whole community. `patroller` and
 * `firefighter` are each in one department, `both` in the two.
 */
beforeAll(async () => {
  await new Promise<void>((resolve) => bot.listen(0, "127.0.0.1", resolve));
  process.env.BOT_SERVICE_URL = `http://127.0.0.1:${(bot.address() as AddressInfo).port}`;
  api = await startApi();
  world = await createWorld(api);
  const { patrol, fire } = world;
  const staff: { name: string; permissions: PermissionKey[]; departmentId?: string } = {
    name: "Captain",
    permissions: ["cms.warnings.manage"],
    departmentId: patrol.id
  };
  ids.captain = await join("captain", patrol.id);
  await giveRank(ids.captain, staff);
  ids.marshal = await join("marshal");
  await giveRank(ids.marshal, {
    name: "Marshal",
    permissions: ["cms.warnings.manage", "cms.audit.read"]
  });
  ids.patroller = await join("patroller", patrol.id);
  ids.firefighter = await join("firefighter", fire.id);
  ids.both = await join("both", patrol.id, fire.id);
});

afterAll(async () => {
  await api?.stop();
  bot.close();
});

async function join(name: string, ...departmentIds: string[]): Promise<string> {
  await api.signUp(name);
  const { added } = await api.must("owner", "POST", "/v1/members/add", { robloxUsernames: [name] });
  const id = added[0].membershipId;
  for (const departmentId of departmentIds) {
    await api.must("owner", "POST", `/v1/departments/${departmentId}/members/${id}`);
  }
  return id;
}

async function giveRank(membershipId: string, rank: object) {
  const { rank: created } = await api.must("owner", "POST", "/v1/ranks", rank);
  await api.must("owner", "POST", `/v1/ranks/${created.id}/members/${membershipId}`);
}

const draft = (membershipId: string, more: object = {}) => ({
  membershipId,
  departmentId: null,
  points: 2,
  reason: "Rammed a unit on Main St",
  expiresOn: null,
  ...more
});
const give = async (as: string, membershipId: string, more: object = {}): Promise<string> =>
  (await api.must(as, "POST", "/v1/warnings", draft(membershipId, more))).id;
const tryGive = async (as: string, membershipId: string, more: object = {}) =>
  (await api.call(as, "POST", "/v1/warnings", draft(membershipId, more))).status;
const post = async (as: string, path: string, body: object = {}) =>
  (await api.call(as, "POST", `/v1/warnings/${path}`, body)).status;
const listed = async (as: string): Promise<string[]> => {
  const { appeals, warnings } = await api.must(as, "GET", "/v1/warnings");
  return [...appeals, ...warnings].map(({ id }: { id: string }) => id);
};
const own = async (as: string) => (await api.must(as, "GET", "/v1/my-warnings")).warnings;
const ownOne = async (as: string, id: string) =>
  (await own(as)).find((warning: { id: string }) => warning.id === id);

describe("what members see", () => {
  it("is their own warnings, never someone else's", async () => {
    const mine = await give("marshal", ids.patroller);
    const other = await give("marshal", ids.firefighter);
    const seen = (await own("patroller")).map(({ id }: { id: string }) => id);
    expect(seen).toContain(mine);
    expect(seen).not.toContain(other);

    for (const path of [
      "/v1/warnings",
      "/v1/warnings/people",
      `/v1/members/${ids.firefighter}/warnings`,
      `/v1/members/${ids.patroller}/warnings`
    ]) {
      expect((await api.call("patroller", "GET", path)).status, path).toBe(403);
    }
    expect(await post("patroller", `${other}/appeal`, { appeal: "Let them off" })).toBe(404);
    expect(await post("patroller", `${mine}/withdraw`, { reason: "No" })).toBe(403);
  });

  it("never says who gave it, or who decided on it", async () => {
    const id = await give("marshal", ids.patroller);
    await api.must("patroller", "POST", `/v1/warnings/${id}/appeal`, { appeal: "It was lag" });
    await api.must("owner", "POST", `/v1/warnings/${id}/appeal/deny`, { answer: "We saw it" });
    const withdrawn = await give("marshal", ids.patroller);
    await api.must("marshal", "POST", `/v1/warnings/${withdrawn}/withdraw`, { reason: "Mistake" });

    const body = JSON.stringify(await api.must("patroller", "GET", "/v1/my-warnings"));
    const { member } = await api.must("owner", "GET", `/v1/members/${ids.marshal}`);
    for (const secret of ["marshal", "owner", ids.marshal, member.accountId, "givenBy", "By"]) {
      expect(body, secret).not.toContain(secret);
    }
  });

  it("stays that way for staff who were warned themselves", async () => {
    const id = await give("owner", ids.marshal, { reason: "Slept at the console" });
    expect(await listed("marshal")).not.toContain(id);
    expect((await api.call("marshal", "GET", `/v1/members/${ids.marshal}/warnings`)).status).toBe(403);
    expect(JSON.stringify(await own("marshal"))).not.toContain("owner");
    expect(await listed("owner")).toContain(id);

    // They read the audit log, but not who warned them.
    const audit = async (as: string) =>
      (await api.must(as, "GET", "/v1/audit-logs?action=warning.issued&limit=100")).entries
        .map(({ objectId }: { objectId: string }) => objectId);
    expect(await audit("marshal")).toContain(ids.patroller);
    expect(await audit("marshal")).not.toContain(ids.marshal);
    expect(await audit("owner")).toContain(ids.marshal);
  });
});

describe("what a department lead sees", () => {
  it("is their department's warnings about people in it", async () => {
    const patrol = { departmentId: world.patrol.id };
    const theirs = await give("owner", ids.both, { ...patrol, points: 3 });
    const fires = await give("owner", ids.both, { departmentId: world.fire.id, points: 5 });
    const community = await give("owner", ids.both, { points: 7 });
    const outside = await give("owner", ids.firefighter, { departmentId: world.fire.id });

    const seen = await listed("captain");
    expect(seen).toContain(theirs);
    for (const hidden of [fires, community, outside]) expect(seen).not.toContain(hidden);

    // Nor do the totals give the others away.
    const page = await api.must("captain", "GET", `/v1/members/${ids.both}/warnings`);
    expect(page).toMatchObject({ points: 3, warnings: [{ id: theirs, memberPoints: 3 }] });
    expect(page.warnings).toHaveLength(1);
    const all = await api.must("marshal", "GET", `/v1/members/${ids.both}/warnings`);
    expect(all.points).toBe(15);

    expect((await api.call("captain", "GET", `/v1/members/${ids.firefighter}/warnings`)).status).toBe(403);
    for (const hidden of [fires, community]) {
      expect(await post("captain", `${hidden}/withdraw`, { reason: "Mine now" })).toBe(404);
      expect(await post("captain", `${hidden}/appeal/accept`)).toBe(404);
    }
  });

  it("ends when the person leaves the department", async () => {
    const id = await join("leaver", world.patrol.id);
    const warning = await give("captain", id, { departmentId: world.patrol.id });
    expect(await listed("captain")).toContain(warning);
    await api.must("owner", "DELETE", `/v1/departments/${world.patrol.id}/members/${id}`);
    expect(await listed("captain")).not.toContain(warning);
    expect(await post("captain", `${warning}/withdraw`, { reason: "Left" })).toBe(404);
    expect(await listed("marshal")).toContain(warning);
  });
});

describe("giving a warning", () => {
  it("only reaches people below the caller", async () => {
    const patrol = { departmentId: world.patrol.id };
    expect(await tryGive("patroller", ids.both)).toBe(403);
    expect(await tryGive("captain", ids.patroller)).toBe(403);
    expect(await tryGive("captain", ids.firefighter, patrol)).toBe(403);
    expect(await tryGive("captain", ids.both, { departmentId: world.fire.id })).toBe(403);
    // Their chief, and themselves.
    expect(await tryGive("captain", world.memberIds.lead, patrol)).toBe(403);
    expect(await tryGive("captain", ids.captain, patrol)).toBe(403);
    expect(await tryGive("marshal", world.memberIds.admin)).toBe(403);
    expect(await tryGive("marshal", ids.captain, patrol)).toBe(200);
    // Not someone who isn't in the department it's about.
    expect(await tryGive("marshal", ids.firefighter, patrol)).toBe(403);
    expect(await tryGive("marshal", world.memberIds.suspended)).toBe(409);
  });

  it("offers exactly the people it would accept", async () => {
    const people = async (as: string) => {
      const { people } = await api.must(as, "GET", "/v1/warnings/people");
      return new Map<string, (string | null)[]>(people.map((person: any) => [person.id, person.about]));
    };
    const captain = await people("captain");
    expect(captain.get(ids.both)).toEqual([world.patrol.id]);
    for (const id of [ids.firefighter, ids.captain, world.memberIds.lead]) {
      expect(captain.has(id)).toBe(false);
    }
    const marshal = await people("marshal");
    expect(new Set(marshal.get(ids.both))).toEqual(new Set([null, world.patrol.id, world.fire.id]));
    for (const id of [ids.marshal, world.memberIds.admin, world.memberIds.suspended]) {
      expect(marshal.has(id)).toBe(false);
    }
  });

  it("wants real points and a day that's still to come", async () => {
    const today = dayAt(new Date(), "UTC");
    for (const wrong of [
      { points: -1 },
      { points: 101 },
      { points: 1.5 },
      { reason: "  " },
      { expiresOn: addDays(today, -1) },
      { expiresOn: "2027-02-30" },
      { expiresOn: undefined },
      { departmentId: undefined }
    ]) {
      expect(await tryGive("marshal", ids.patroller, wrong), JSON.stringify(wrong)).toBe(400);
    }
    const id = await give("marshal", ids.patroller, { points: 0, expiresOn: today });
    expect(await ownOne("patroller", id)).toMatchObject({ state: "counts", expiresOn: today });
  });
});

it("stops counting points that ran out or were withdrawn", async () => {
  const { db, schema } = await import("@open8/db");
  const id = await join("driver");
  await api.must("owner", "PATCH", "/v1/community", { warningPointLimit: 5 });
  const [expired, withdrawn] = [
    await give("marshal", id, { points: 10 }),
    await give("marshal", id, { points: 20 })
  ];
  await give("marshal", id, { points: 5 });
  await db
    .update(schema.warnings)
    .set({ expiresAt: new Date(Date.now() - 60_000) })
    .where(eq(schema.warnings.id, expired));
  expect(await post("marshal", `${withdrawn}/withdraw`)).toBe(400);
  expect(await post("marshal", `${withdrawn}/withdraw`, { reason: "Wrong person" })).toBe(200);
  expect(await post("marshal", `${withdrawn}/withdraw`, { reason: "Again" })).toBe(409);

  const page = await api.must("marshal", "GET", `/v1/members/${id}/warnings`);
  expect(page).toMatchObject({ points: 5, pointLimit: 5, canGive: true });
  expect(page.warnings[0].memberPoints).toBe(5);
  expect((await ownOne("driver", expired)).state).toBe("expired");
  expect((await api.must("driver", "GET", "/v1/home")).ownWarnings).toBe(1);
  expect(await post("driver", `${expired}/appeal`, { appeal: "Late" })).toBe(409);
  expect(await post("driver", `${withdrawn}/appeal`, { appeal: "Late" })).toBe(409);

  const { entries } = await api.must("owner", "GET", `/v1/audit-logs?action=warning.withdrawn&objectId=${id}`);
  expect(entries[0]).toMatchObject({ reason: "Wrong person", metadata: { warningId: withdrawn } });

  for (const wrong of [0, 1.5, "5", 1001]) {
    const { status } = await api.call("owner", "PATCH", "/v1/community", { warningPointLimit: wrong });
    expect(status, String(wrong)).toBe(400);
  }
  await api.must("owner", "PATCH", "/v1/community", { warningPointLimit: null });
});

describe("appeals", () => {
  const waiting = async (as: string) => (await api.must(as, "GET", "/v1/home")).appealsWaiting;

  it("are sent once, and an accepted one withdraws the warning", async () => {
    const id = await give("captain", ids.patroller, { departmentId: world.patrol.id });
    expect(await post("patroller", `${id}/appeal`, { appeal: "" })).toBe(400);
    const before = { captain: await waiting("captain"), marshal: await waiting("marshal") };
    expect(await post("patroller", `${id}/appeal`, { appeal: "That wasn't me" })).toBe(200);
    expect(await post("patroller", `${id}/appeal`, { appeal: "Really" })).toBe(409);

    expect(await waiting("captain")).toBe(before.captain + 1);
    expect(await waiting("marshal")).toBe(before.marshal + 1);
    expect(await waiting("patroller")).toBe(0);
    expect((await listed("captain"))[0]).toBe(id);

    expect(await post("captain", `${id}/withdraw`, { reason: "Fine" })).toBe(409);
    expect(await post("patroller", `${id}/appeal/accept`)).toBe(403);
    expect(await post("captain", `${id}/appeal/accept`, { answer: "Sorry!" })).toBe(200);
    expect(await post("captain", `${id}/appeal/deny`, { answer: "No" })).toBe(409);
    expect(await ownOne("patroller", id)).toMatchObject({
      state: "withdrawn",
      appeal: { outcome: "accepted", answer: "Sorry!" }
    });
    expect(await waiting("captain")).toBe(before.captain);
  });

  it("need an answer to be turned down, and the warning stays", async () => {
    const id = await give("marshal", ids.patroller);
    await post("patroller", `${id}/appeal`, { appeal: "Too harsh" });
    expect(await post("marshal", `${id}/appeal/deny`)).toBe(400);
    expect(await post("marshal", `${id}/appeal/deny`, { answer: "It's on video" })).toBe(200);
    expect(await ownOne("patroller", id)).toMatchObject({
      state: "counts",
      appeal: { outcome: "denied", answer: "It's on video" }
    });
    expect(await post("patroller", `${id}/appeal`, { appeal: "Again" })).toBe(409);
    expect(await post("marshal", `${id}/withdraw`, { reason: "Changed our mind" })).toBe(200);
  });

  it("can't be decided by the person they're from, or someone below them", async () => {
    const id = await give("owner", ids.marshal);
    expect(await post("marshal", `${id}/appeal`, { appeal: "I was on break" })).toBe(200);
    expect(await post("marshal", `${id}/appeal/accept`)).toBe(403);
    expect(await post("marshal", `${id}/withdraw`, { reason: "Mine" })).toBe(403);

    const chief = await give("owner", world.memberIds.lead, { departmentId: world.patrol.id });
    await post("lead", `${chief}/appeal`, { appeal: "No way" });
    const before = await waiting("captain");
    expect(await post("captain", `${chief}/appeal/accept`)).toBe(403);
    expect(before).toBe(0);
    const { appeals } = await api.must("captain", "GET", "/v1/warnings");
    expect(appeals).toMatchObject([{ id: chief, canManage: false }]);
  });
});

it("messages people who linked Discord, without naming staff", async () => {
  const { db, schema } = await import("@open8/db");
  await db
    .update(schema.platformAccounts)
    .set({ discordUserId: "42" })
    .where(eq(schema.platformAccounts.displayName, "firefighter"));
  messages.length = 0;
  const id = await give("marshal", ids.firefighter, { points: 1, reason: "Blocked the station" });
  await vi.waitFor(() => expect(messages).toHaveLength(1));
  expect(messages[0]).toMatchObject({ userId: "42", embeds: [{ title: "You got a warning" }] });
  expect(messages[0].embeds[0].description).toContain("Blocked the station\n\n1 point.");

  await post("firefighter", `${id}/appeal`, { appeal: "There was a fire" });
  await post("marshal", `${id}/appeal/deny`, { answer: "There wasn't" });
  await vi.waitFor(() => expect(messages).toHaveLength(2));
  expect(messages[1].embeds[0].title).toBe("Your appeal was turned down");
  expect(messages[1].embeds[0].description).toContain("There wasn't");
  expect(JSON.stringify(messages)).not.toContain("marshal");
});
