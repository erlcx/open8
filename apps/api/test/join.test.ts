import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { db } from "@open8/db";

import { startApi, type TestApi } from "./harness";

let api: TestApi;
let department: string;
let cadet: string;
let chief: string;

/** Roblox accounts that exist, by lowercase name. */
const roblox: Record<string, { id: number; name: string }> = {
  future: { id: 501, name: "Future" },
  later: { id: 502, name: "Later" }
};
let robloxIsUp = true;

beforeAll(async () => {
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url) !== "https://users.roblox.com/v1/usernames/users") return realFetch(url, init);
    if (!robloxIsUp) throw new Error("offline");
    const { usernames } = JSON.parse(String(init?.body)) as { usernames: string[] };
    return Response.json({
      data: usernames.flatMap((requestedUsername) => {
        const user = roblox[requestedUsername.toLowerCase()];
        return user ? [{ requestedUsername, ...user }] : [];
      })
    });
  });

  api = await startApi();
  for (const name of ["owner", "manager", "aXbob", "one", "two", "three", "four", "banned"]) {
    await api.signUp(name);
  }
  await api.must("owner", "POST", "/v1/community", { name: "Test County" });
  ({
    department: { id: department }
  } = await api.must("owner", "POST", "/v1/departments", {
    name: "Patrol",
    shortName: "PTL",
    callsignFormat: "1A-NN"
  }));
  const rank = async (name: string, position: number, permissions: string[] = []) =>
    (
      await api.must("owner", "POST", "/v1/ranks", {
        name,
        departmentId: department,
        position,
        permissions
      })
    ).rank.id as string;
  chief = await rank("Chief", 0, ["cms.ranks.manage"]);
  cadet = await rank("Cadet", 10, ["cad.access"]);

  const manager = await add("manager");
  const { rank: staff } = await api.must("owner", "POST", "/v1/ranks", {
    name: "Recruiter",
    permissions: ["cms.members.manage", "cms.members.read", "cad.access"]
  });
  await api.must("owner", "POST", `/v1/ranks/${staff.id}/members/${manager}`);
});

beforeEach(() => {
  robloxIsUp = true;
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await api?.stop();
});

const people = (names: string[], place: object = {}, as = "owner") =>
  api.call(as, "POST", "/v1/members/add", { robloxUsernames: names, ...place });

async function add(name: string) {
  return (await people([name])).body.added[0].membershipId as string;
}

const newLink = (body: object, as = "owner") => api.call(as, "POST", "/v1/join-links", body);
const join = (user: string, code: string) => api.call(user, "POST", "/v1/join", { code });
const me = async (user: string) => (await api.call(user, "GET", "/v1/home")).body.me;

it("adds the exact usernames, whatever their case, and says what's wrong with the rest", async () => {
  // `_` and `%` match anything in ILIKE.
  const { body } = await people(["AXBOB", "a_bob", "manager"]);
  expect(body.added).toMatchObject([{ name: "aXbob" }]);
  expect(body.pending).toEqual([]);
  expect(body.problems.map((problem: { robloxUsername: string }) => problem.robloxUsername)).toEqual(
    ["a_bob", "manager"]
  );
  expect((await people(["aXbo%"])).status).toBe(400);
});

it("waits for people who haven't signed in, and lets them straight in when they do", async () => {
  const { body } = await people(["future"], { departmentId: department, rankId: cadet });
  expect(body).toMatchObject({ added: [], pending: ["Future"], problems: [] });
  const waiting = async () => (await api.call("owner", "GET", "/v1/pending-members")).body.members;
  expect(await waiting()).toMatchObject([
    { robloxUsername: "Future", robloxUserId: "501", rank: { name: "Cadet" }, works: true }
  ]);

  await signInAs("501", "Future");
  const member = await db.query.communityMemberships.findFirst({
    where: (table, { eq }) => eq(table.robloxUserId, "501")
  });
  expect(member?.status).toBe("active");
  const place = await db.query.memberDepartmentAssignments.findFirst({
    where: (table, { eq }) => eq(table.membershipId, member!.id)
  });
  expect(place?.callsign).toBe("1A-01");
  expect(await waiting()).toEqual([]);
});

it("doesn't call a name wrong when Roblox can't be asked", async () => {
  robloxIsUp = false;
  const { body } = await people(["later"]);
  expect(body.problems).toMatchObject([{ message: expect.stringContaining("Roblox didn't answer") }]);
});

it("lets people in through a link, where it says and as often as it says", async () => {
  const { link } = (await newLink({ departmentId: department, rankId: cadet, maxUses: 1 })).body;
  const preview = await api.call("one", "GET", `/v1/join/${link.code}`);
  expect(preview.body).toMatchObject({
    community: { name: "Test County" },
    department: { name: "Patrol" },
    rank: { name: "Cadet" },
    membershipStatus: null
  });

  const statuses = await Promise.all(["one", "two"].map(async (user) => (await join(user, link.code)).status));
  expect(statuses.sort()).toEqual([200, 423]);
  const [joined] = (await Promise.all(["one", "two"].map((user) => api.call(user, "GET", "/v1/home"))))
    .filter((response) => response.status === 200);
  expect(joined.body.me.departments).toMatchObject([{ callsign: "1A-02", rank: { name: "Cadet" } }]);
});

it("won't take a cancelled, expired or made-up link", async () => {
  const { link } = (await newLink({})).body;
  await api.must("owner", "DELETE", `/v1/join-links/${link.id}`);
  expect((await join("three", link.code)).status).toBe(423);
  expect((await join("three", "nonsense")).status).toBe(423);
  expect((await api.call("three", "GET", "/v1/join/nonsense")).status).toBe(423);
  expect((await api.call("three", "POST", "/v1/join")).status).toBe(403);
  for (const body of [{ maxUses: 0 }, { expiresInDays: 1.5 }, { rankId: cadet }]) {
    expect((await newLink(body)).status).toBe(400);
  }
});

it("can't hand out more than its creator could, then or later", async () => {
  // A Chief manages ranks, which the recruiter may not.
  for (const send of [
    newLink({ departmentId: department, rankId: chief }, "manager"),
    people(["later"], { departmentId: department, rankId: chief }, "manager")
  ]) {
    expect((await send).status).toBe(403);
  }

  const { link } = (await newLink({ departmentId: department, rankId: cadet }, "manager")).body;
  await people(["later"], {}, "manager");
  const manager = (await me("manager")).membershipId;
  await api.must("owner", "POST", `/v1/members/${manager}/suspend`);

  expect((await join("three", link.code)).status).toBe(423);
  await signInAs("502", "Later");
  const [invitation] = (await api.call("owner", "GET", "/v1/pending-members")).body.members;
  expect(invitation).toMatchObject({ robloxUsername: "Later", works: false });
  const links = (await api.call("owner", "GET", "/v1/join-links")).body.links;
  expect(links.find(({ id }: { id: string }) => id === link.id)).toMatchObject({ works: false });

  await api.must("owner", "POST", `/v1/members/${manager}/restore`);
  expect((await join("three", link.code)).status).toBe(200);
});

it("keeps out people staff have banned or removed", async () => {
  const id = await add("banned");
  await api.must("owner", "POST", `/v1/members/${id}/ban`);
  const { link } = (await newLink({})).body;
  expect((await join("banned", link.code)).status).toBe(423);
  expect((await people(["banned"])).body.problems).toMatchObject([
    { message: expect.stringContaining("Already banned") }
  ]);
  expect((await join("owner", link.code)).status).toBe(409);
});

async function signInAs(id: string, name: string) {
  const { internalSecret } = await import("@open8/service-config");
  const response = await api.app.inject({
    method: "POST",
    url: "/internal/auth/login",
    headers: { "x-internal-secret": internalSecret },
    payload: { profile: { id, name } }
  });
  expect(response.statusCode).toBe(200);
}
