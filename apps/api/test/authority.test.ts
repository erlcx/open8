import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import type { PermissionKey } from "@open8/permissions";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { startApi, type TestApi } from "./harness";
import { createWorld, type World } from "./world";

type Method = "GET" | "POST" | "PATCH" | "DELETE";

let api: TestApi;
let world: World;

/** What the API asked the bot to sync: membership ids, or "community" for everyone. */
const synced: string[] = [];
const bot = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    if (request.url === "/internal/sync/community") synced.push("community");
    if (request.url === "/internal/sync/member") synced.push(JSON.parse(body).membershipId);
    response.writeHead(200, { "content-type": "application/json" }).end("{}");
  });
});

beforeAll(async () => {
  await new Promise<void>((resolve) => bot.listen(0, "127.0.0.1", resolve));
  process.env.BOT_SERVICE_URL = `http://127.0.0.1:${(bot.address() as AddressInfo).port}`;
  api = await startApi();
  world = await createWorld(api);
});

afterAll(async () => {
  await api?.stop();
  bot.close();
});

beforeEach(() => void synced.splice(0));

const send = (user: string, method: Method, path: string, body?: object) =>
  api.call(user, method, `/v1${path}`, body ?? (method === "GET" ? undefined : {}));
const status = async (...args: Parameters<typeof send>) => (await send(...args)).status;
const owner = (method: Method, path: string, body?: object) =>
  api.must("owner", method, `/v1${path}`, body ?? (method === "GET" ? undefined : {}));

/** Sign someone up and make them a member. */
async function join(name: string): Promise<string> {
  await api.signUp(name);
  return (await owner("POST", "/members/add", { robloxUsernames: [name] })).added[0].membershipId;
}

interface NewRank {
  permissions?: PermissionKey[];
  isAdmin?: boolean;
  departmentId?: string;
  position?: number;
}

let ranksMade = 0;
async function makeRank(rank: NewRank): Promise<string> {
  const body = { name: `Rank ${++ranksMade}`, permissions: [], ...rank };
  return (await owner("POST", "/ranks", body)).rank.id;
}

/** A new member holding a new rank, in the rank's department if it has one. */
async function hire(name: string, rank: NewRank) {
  const id = await join(name);
  if (rank.departmentId) await owner("POST", `/departments/${rank.departmentId}/members/${id}`);
  const rankId = await makeRank(rank);
  await owner("POST", `/ranks/${rankId}/members/${id}`);
  return { id, rankId };
}

async function makeDepartment(shortName: string): Promise<{ id: string; slug: string }> {
  return (await owner("POST", "/departments", { name: `Department ${shortName}`, shortName }))
    .department;
}

const ranksOf = async (id: string): Promise<string[]> =>
  (await owner("GET", `/members/${id}`)).member.ranks.map((row: any) => row.rank.id);
const statusOf = async (id: string) => (await owner("GET", `/members/${id}`)).member.status;

async function openForm(departmentId?: string): Promise<string> {
  const { form } = await owner("POST", "/applications", {
    kind: departmentId ? "department" : "community",
    title: "Join us",
    targetDepartmentId: departmentId,
    status: "open"
  });
  return form.id;
}

const apply = async (name: string, formId: string): Promise<string> =>
  (await api.must(name, "POST", `/v1/apply/${formId}`, {})).response.id;

describe("accepting applications", () => {
  it("can't be done to your own", async () => {
    const { id: departmentId } = await makeDepartment("SELF");
    await hire("selfreviewer", { permissions: ["cms.applications.manage"] });
    const response = await apply("selfreviewer", await openForm(departmentId));
    for (const action of ["status", "accept", "deny"]) {
      const body = action === "status" ? { status: "interview" } : {};
      expect(
        await status("selfreviewer", "POST", `/application-responses/${response}/${action}`, body),
        action
      ).toBe(403);
    }
    const { body } = await send("selfreviewer", "GET", `/application-responses/${response}`);
    expect(body.canReview).toBe(false);
  });

  it("can't hand out a rank the reviewer couldn't assign", async () => {
    const { id: departmentId } = await makeDepartment("ACC");
    const formId = await openForm(departmentId);
    const chief = await makeRank({ departmentId, isAdmin: true });
    await hire("recruiter", { departmentId, permissions: ["cms.applications.review"] });
    await hire("captain", {
      departmentId,
      permissions: ["cms.applications.review", "cms.members.manage"]
    });
    const cadet = await makeRank({ departmentId });
    const applicant = await join("applicant");
    const accept = `/application-responses/${await apply("applicant", formId)}/accept`;

    expect(await status("recruiter", "POST", accept, { rankId: chief })).toBe(403);
    expect(await status("recruiter", "POST", accept, { rankId: cadet })).toBe(403);
    expect(await status("captain", "POST", accept, { rankId: chief })).toBe(403);
    expect(await status("captain", "POST", accept, { rankId: cadet })).toBe(200);
    expect(await ranksOf(applicant)).toEqual([cadet]);
    await vi.waitFor(() => expect(synced).toContain(applicant));
  });

  it("doesn't lift a suspension or skip the guards on bringing someone back", async () => {
    await owner("PATCH", "/community", { accessMode: "application" });
    const formId = await openForm();
    await hire("appmanager", { permissions: ["cms.applications.manage"] });
    await hire("hiring", { permissions: ["cms.applications.manage", "cms.members.manage"] });

    expect(await status("suspended", "POST", `/apply/${formId}`)).toBe(403);

    const { id, rankId } = await hire("returning", { permissions: ["cms.audit.read"] });
    await owner("POST", `/members/${id}/remove`);
    const accept = `/application-responses/${await apply("returning", formId)}/accept`;

    await owner("POST", `/members/${id}/suspend`);
    expect(await status("owner", "POST", accept)).toBe(423);
    await owner("POST", `/members/${id}/remove`);

    expect(await status("appmanager", "POST", accept)).toBe(403);
    expect(await statusOf(id)).toBe("removed");
    expect(await status("hiring", "POST", accept)).toBe(200);
    expect(await statusOf(id)).toBe("active");
    expect(await ranksOf(id)).not.toContain(rankId);
    await owner("PATCH", "/community", { accessMode: "public" });
  });

  it("decides once when two reviewers answer at the same time", async () => {
    const { id: departmentId } = await makeDepartment("RACE");
    const formId = await openForm(departmentId);
    for (let i = 0; i < 6; i++) {
      await join(`racer${i}`);
      const response = `/application-responses/${await apply(`racer${i}`, formId)}`;
      const results = await Promise.all([
        status("owner", "POST", `${response}/accept`),
        status("owner", "POST", `${response}/deny`)
      ]);
      expect(results.sort()).toEqual([200, 423]);
    }
  });

  it("keeps answers from people who only edit the form", async () => {
    const { id: departmentId } = await makeDepartment("EDIT");
    const formId = await openForm(departmentId);
    await hire("formeditor", { departmentId, permissions: ["cms.applications.edit"] });
    await join("answerer");
    const response = await apply("answerer", formId);
    expect(await status("formeditor", "GET", `/applications/${formId}`)).toBe(200);
    expect(await status("formeditor", "GET", `/application-responses/${response}`)).toBe(403);
    expect((await send("formeditor", "GET", "/application-responses")).body.responses).toEqual([]);
  });

  it("shows a reviewer someone's other applications, but only to their own department", async () => {
    const mine = await makeDepartment("MINE");
    const other = await makeDepartment("OTHER");
    await hire("minereviewer", { departmentId: mine.id, permissions: ["cms.applications.review"] });
    await join("serial");
    const response = await apply("serial", await openForm(mine.id));
    await apply("serial", await openForm(other.id));
    await join("someoneelse");
    await apply("someoneelse", await openForm(mine.id));

    const detail = `/application-responses/${response}`;
    const { applicant } = (await owner("GET", detail)).response;
    expect(applicant.membership).toMatchObject({ status: "active" });
    const { body } = await send("minereviewer", "GET", detail);
    expect(body.response.applicant.membership).toBeNull();

    const list = `/application-responses?applicantId=${applicant.id}`;
    expect((await owner("GET", list)).responses).toHaveLength(2);
    expect((await send("minereviewer", "GET", list)).body.responses).toMatchObject([{ id: response }]);
  });

  it("is off while viewing as a rank", async () => {
    const { id: departmentId } = await makeDepartment("VIEW");
    const { statusCode } = await api.app.inject({
      method: "POST",
      url: `/v1/apply/${await openForm(departmentId)}`,
      headers: { cookie: "as=admin", "x-open8-view-as": world.rankIds.auditor },
      payload: {}
    });
    expect(statusCode).toBe(403);
  });
});

describe("the community ladder", () => {
  it("stops moderators from touching anyone at or above them", async () => {
    const { admin: adminRank } = world.rankIds;
    const { admin } = world.memberIds;
    const { id: moderator, rankId } = await hire("moderator", {
      permissions: ["cms.members.read", "cms.members.manage"]
    });
    const peer = await join("peer");
    await owner("POST", `/ranks/${rankId}/members/${peer}`);
    const low = await makeRank({});
    const newcomer = await join("newcomer");

    for (const target of [admin, peer]) {
      expect(await status("moderator", "POST", `/members/${target}/ban`)).toBe(403);
      expect(await status("moderator", "POST", `/ranks/${low}/members/${target}`)).toBe(403);
    }
    expect(await status("moderator", "DELETE", `/ranks/${adminRank}/members/${admin}`)).toBe(403);
    expect(await status("moderator", "DELETE", `/ranks/${rankId}/members/${peer}`)).toBe(403);
    expect(await status("moderator", "POST", `/ranks/${rankId}/members/${newcomer}`)).toBe(403);
    expect(await ranksOf(admin)).toEqual([adminRank]);

    expect(await status("moderator", "POST", `/ranks/${low}/members/${newcomer}`)).toBe(200);
    expect(await status("moderator", "DELETE", `/ranks/${low}/members/${newcomer}`)).toBe(200);
    // Stepping down is always possible.
    expect(await status("moderator", "DELETE", `/ranks/${rankId}/members/${moderator}`)).toBe(200);
  });

  it("stops rank managers from changing ranks at or above their own", async () => {
    const { admin: adminRank, auditor } = world.rankIds;
    const { rankId: own } = await hire("rankmanager", { permissions: ["cms.ranks.manage"] });
    const [first, second] = [await makeRank({}), await makeRank({})];
    const { ranks } = await owner("GET", "/ranks");
    const position = (id: string) => ranks.find((rank: any) => rank.id === id).position;

    const edit = (id: string, body: object) => status("rankmanager", "PATCH", `/ranks/${id}`, body);
    expect(await edit(adminRank, { isAdmin: false })).toBe(403);
    expect(await edit(own, { name: "Boss" })).toBe(403);
    expect(await edit(first, { position: position(adminRank) })).toBe(403);
    expect(await status("rankmanager", "DELETE", `/ranks/${adminRank}`)).toBe(403);
    expect(
      await status("rankmanager", "POST", "/ranks", { name: "Top", permissions: [], position: 1 })
    ).toBe(403);

    const reorder = (ids: string[]) =>
      status("rankmanager", "POST", "/ranks/reorder", {
        ranks: ids.map((rankId, index) => ({ rankId, position: index + 1 }))
      });
    const ladder: string[] = ranks
      .filter((rank: any) => !rank.departmentId && !rank.systemKey)
      .map((rank: any) => rank.id);
    const above = ladder.slice(0, ladder.indexOf(own));
    const below = ladder.slice(ladder.indexOf(own) + 1);
    expect(above).toContain(auditor);
    expect(await reorder([own, ...above, ...below])).toBe(403);
    expect(await reorder([...[...above].reverse(), own, ...below])).toBe(403);
    expect(await reorder([...above, first, own, second])).toBe(403);
    // Sending only some of the ladder can't slip past the ranks that were left out.
    expect(await reorder([first])).toBe(403);

    expect(await edit(first, { name: "Renamed", isAdmin: false })).toBe(200);
    // The CMS renumbers everything; only the order above has to stay.
    expect(await reorder([...above, own, ...[...below].reverse()])).toBe(200);
    expect(await status("rankmanager", "DELETE", `/ranks/${second}`)).toBe(200);
  });

  it("keeps the Owner rank as it is and Everyone within what the editor holds", async () => {
    const { ranks } = await owner("GET", "/ranks");
    const system = (key: string) => ranks.find((rank: any) => rank.systemKey === key).id;
    const { members } = await owner("GET", "/members");
    const ownerId = members.find((member: any) => member.account.displayName === "owner").id;
    await hire("everyonemanager", {
      permissions: ["cms.ranks.manage", "cms.members.manage", "cms.audit.read"]
    });

    for (const user of ["owner", "everyonemanager"]) {
      expect(await status(user, "PATCH", `/ranks/${system("owner")}`, { iconUrl: null })).toBe(423);
      expect(await status(user, "DELETE", `/ranks/${system("owner")}/members/${ownerId}`)).toBe(
        423
      );
    }
    const everyone = `/ranks/${system("everyone")}`;
    const setEveryone = (user: string, permissions: string[]) =>
      status(user, "PATCH", everyone, { name: "Everyone", isAdmin: false, permissions });
    expect(await setEveryone("everyonemanager", ["cms.media.manage"])).toBe(403);
    expect(await setEveryone("everyonemanager", ["cms.audit.read"])).toBe(200);
    expect(await setEveryone("owner", [])).toBe(200);
    expect(await status("owner", "PATCH", everyone, { isAdmin: true })).toBe(423);
  });

  it("leaves one rank per ladder when two are given at once", async () => {
    const id = await join("tworanks");
    const [a, b] = [await makeRank({}), await makeRank({})];
    for (let i = 0; i < 4; i++) {
      await Promise.all([a, b].map((rank) => send("owner", "POST", `/ranks/${rank}/members/${id}`)));
      expect(await ranksOf(id)).toHaveLength(1);
    }
  });
});

describe("a department's ladder", () => {
  it("lets leads run it below their own rank only", async () => {
    const department = await makeDepartment("LEAD");
    const departmentId = department.id;
    const permissions: PermissionKey[] = [
      "cms.departments.read",
      "cms.members.manage",
      "cms.ranks.manage"
    ];
    const chief = await hire("chief", { departmentId, permissions });
    const lieutenant = await hire("lieutenant", { departmentId, permissions });
    const officer = await hire("rookie", { departmentId });
    const adminInside = world.memberIds.admin;
    await owner("POST", `/departments/${departmentId}/members/${adminInside}`);
    const members = `/departments/${departmentId}/members`;

    // Upwards and sideways: no.
    const chiefRank = `/ranks/${chief.rankId}`;
    expect(await status("lieutenant", "DELETE", `${chiefRank}/members/${chief.id}`)).toBe(403);
    expect(await status("lieutenant", "DELETE", `${members}/${chief.id}`)).toBe(403);
    expect(
      await status("lieutenant", "POST", `/ranks/${officer.rankId}/members/${chief.id}`)
    ).toBe(403);
    expect(await status("lieutenant", "POST", `${chiefRank}/members/${lieutenant.id}`)).toBe(403);
    expect(await status("lieutenant", "PATCH", chiefRank, { permissions: [] })).toBe(403);
    expect(await status("chief", "DELETE", `${members}/${adminInside}`)).toBe(403);

    // Downwards, without holding any community rank: yes.
    const step = await makeRank({ departmentId });
    expect(await status("chief", "POST", `/ranks/${step}/members/${lieutenant.id}`)).toBe(200);
    expect(await status("chief", "PATCH", `/ranks/${lieutenant.rankId}`, { name: "Lt" })).toBe(200);
    expect(
      await status("chief", "POST", "/ranks/reorder", {
        ranks: [chief.rankId, step, lieutenant.rankId, officer.rankId].map((rankId, index) => ({
          rankId,
          position: index
        }))
      })
    ).toBe(200);
    expect(await status("chief", "DELETE", `${members}/${officer.id}`)).toBe(200);
    // Someone who manages every department stands above all of its ranks.
    expect(await status("admin", "DELETE", `${members}/${chief.id}`)).toBe(200);
  });

  it("can't be left for the community's while someone holds the rank", async () => {
    const { rankId } = await hire("mover", { departmentId: world.fire.id });
    expect(await status("owner", "PATCH", `/ranks/${rankId}`, { departmentId: null })).toBe(423);
    const free = await makeRank({ departmentId: world.fire.id, position: 0 });
    const { rank } = await owner("PATCH", `/ranks/${free}`, { departmentId: null });
    expect(rank.position).toBeGreaterThan(1000);
  });

  it("works through the department's slug", async () => {
    const department = await makeDepartment("SLUG");
    await hire("sluglead", {
      departmentId: department.id,
      permissions: ["cms.departments.read", "cms.departments.manage", "cms.members.manage"]
    });
    const member = await join("slugmember");
    const path = `/departments/${department.slug}`;
    expect(await status("sluglead", "GET", path)).toBe(200);
    expect(await status("sluglead", "PATCH", path, { description: "Hi" })).toBe(200);
    expect(await status("sluglead", "POST", `${path}/members/${member}`)).toBe(200);
    expect(await status("sluglead", "DELETE", `${path}/members/${member}`)).toBe(200);
    expect(await status("sluglead", "GET", `/departments/${world.fire.slug}`)).toBe(403);
  });
});

describe("what the rank list says you can do", () => {
  it("matches what the API allows", async () => {
    const { id: departmentId } = await makeDepartment("SAYS");
    const above = await makeRank({ departmentId, position: 0 });
    const { rankId: own } = await hire("sayslead", {
      departmentId,
      position: 1,
      permissions: ["cms.departments.read", "cms.members.manage", "cms.ranks.manage"]
    });
    const strong = await makeRank({ departmentId, position: 2, permissions: ["cad.command"] });
    const low = await makeRank({ departmentId, position: 3 });
    const recruit = await join("saysrecruit");
    await owner("POST", `/departments/${departmentId}/members/${recruit}`);

    const { body } = await send("sayslead", "GET", `/ranks?departmentId=${departmentId}`);
    expect(body.grantable.sort()).toEqual([
      "cms.departments.read",
      "cms.members.manage",
      "cms.ranks.manage"
    ]);
    const says = Object.fromEntries(
      body.ranks.map((rank: any) => [rank.id, [rank.canGive, rank.canManage]])
    );
    // A rank with a permission they lack can be renamed, but not handed out.
    expect(says).toEqual({
      [above]: [false, false],
      [own]: [false, false],
      [strong]: [false, true],
      [low]: [true, true]
    });
    for (const [rankId, [canGive, canManage]] of Object.entries(says) as [string, boolean[]][]) {
      const edit = await status("sayslead", "PATCH", `/ranks/${rankId}`, { name: `Says ${rankId}` });
      expect(edit, rankId).toBe(canManage ? 200 : 403);
      const give = await status("sayslead", "POST", `/ranks/${rankId}/members/${recruit}`);
      expect(give, rankId).toBe(canGive ? 200 : 403);
    }
  });

  it("knows the owner can't be edited and system ranks can't be given", async () => {
    const { ranks } = await owner("GET", "/ranks");
    const system = ranks.filter((rank: any) => rank.systemKey);
    expect(
      Object.fromEntries(system.map((r: any) => [r.systemKey, [r.canGive, r.canManage]]))
    ).toEqual({ owner: [false, false], everyone: [false, true] });
  });
});

describe("a member's history", () => {
  it("tells staff about ranks and departments, and other members only about their status", async () => {
    const { id: departmentId } = await makeDepartment("HIST");
    const { id } = await hire("historic", { departmentId });
    await hire("histreader", { permissions: ["cms.members.read"] });
    const changes = async (user: string) =>
      (await send(user, "GET", `/members/${id}/history`)).body.history.map(
        (entry: any) => entry.metadata.change ?? entry.action
      );
    expect(await changes("owner")).toEqual(["member_promoted", "member_assigned", "member.invited"]);
    expect(await changes("histreader")).toEqual(["member.invited"]);
    const [promoted] = (await send("owner", "GET", `/members/${id}/history`)).body.history;
    expect(promoted).toMatchObject({ rank: {}, department: { shortName: "HIST" } });
  });
});

describe("leaving", () => {
  const cad: PermissionKey[] = [
    "cad.access",
    "cad.records.read",
    "cad.units.manage",
    "cms.members.manage"
  ];
  const onDuty = async (id: string) =>
    (await owner("GET", "/cad/units")).units.some((unit: any) => unit.membershipId === id);

  it("a department ends the rank, its permissions, and duty there", async () => {
    const { id: departmentId } = await makeDepartment("LEFT");
    const { id, rankId } = await hire("leaver", { departmentId, permissions: cad });
    await api.must("leaver", "POST", "/v1/cad/units", { departmentId });
    expect(await status("leaver", "GET", "/cad/civilians")).toBe(200);

    await owner("DELETE", `/departments/${departmentId}/members/${id}`);
    expect(await status("leaver", "GET", "/cad/civilians")).toBe(403);
    expect(await status("leaver", "POST", `/departments/${departmentId}/members/${id}`)).toBe(403);
    expect(await ranksOf(id)).not.toContain(rankId);
    expect(await onDuty(id)).toBe(false);
    const { entries } = await owner("GET", `/audit-logs?objectId=${rankId}`);
    expect(entries[0].metadata).toMatchObject({ change: "member_demoted", membershipId: id });
  });

  it("happens to everyone when the department is archived", async () => {
    const { id: departmentId } = await makeDepartment("GONE");
    const { id, rankId } = await hire("archived", { departmentId, permissions: cad });
    await api.must("archived", "POST", "/v1/cad/units", { departmentId });
    synced.splice(0);

    // Leading a department doesn't include closing it.
    expect(await status("lead", "POST", `/departments/${world.patrol.id}/archive`)).toBe(403);
    await owner("POST", `/departments/${departmentId}/archive`);
    expect(await status("archived", "GET", "/cad/civilians")).toBe(403);
    expect(await onDuty(id)).toBe(false);
    expect(await status("owner", "POST", `/ranks/${rankId}/members/${id}`)).toBe(404);
    await vi.waitFor(() => expect(synced).toContain("community"));
  });

  it("happens to a rank's holders in Discord too when it's deleted", async () => {
    const { rankId } = await hire("deleted", {});
    synced.splice(0);
    await owner("DELETE", `/ranks/${rankId}`);
    await vi.waitFor(() => expect(synced).toContain("community"));
  });

  it.each(["suspend", "remove", "ban"])("by %s ends duty and the live feed", async (action) => {
    const name = `duty${action}`;
    const { id } = await hire(name, { permissions: cad });
    await api.must(name, "POST", "/v1/cad/units", {});
    const socket = await api.app.injectWS("/v1/cad/realtime", {
      headers: { cookie: "as=owner" },
      socket: { remoteAddress: "127.0.0.1" } as Socket
    });
    const boards: string[][] = [];
    socket.on("message", (data) => {
      const { snapshot } = JSON.parse(data.toString());
      if (snapshot) boards.push(snapshot.units.map((unit: any) => unit.membershipId));
    });
    await vi.waitFor(() => expect(boards.at(-1)).toContain(id));

    await owner("POST", `/members/${id}/${action}`);
    expect(await onDuty(id)).toBe(false);
    await vi.waitFor(() => expect(boards.at(-1)).not.toContain(id));
    socket.terminate();
  });
});

describe("what members can read", () => {
  it("leaves out private member data on rosters", async () => {
    const { id: departmentId } = await makeDepartment("READ");
    await hire("cadet", {
      departmentId,
      permissions: ["cms.departments.read", "cad.access", "cad.records.read"]
    });
    const { id, rankId } = await hire("noted", { departmentId });
    await owner("PATCH", `/members/${id}/notes`, { notes: "SECRET" });

    for (const path of [`/departments/${departmentId}`, `/ranks/${rankId}`]) {
      const { status: code, body } = await send("cadet", "GET", path);
      expect(code).toBe(200);
      const text = JSON.stringify(body);
      expect(text).toContain(id);
      expect(text).not.toMatch(/SECRET|"notes"|infractions|applicationHistory|discordUser|"userId"/i);
    }
  });

  it("never shows people the staff notes about themselves", async () => {
    const { id } = await hire("staffer", { permissions: ["cms.members.read", "cms.members.manage"] });
    await owner("PATCH", `/members/${id}/notes`, { notes: "ABOUT YOU" });
    for (const path of ["/community", "/members", `/members/${id}`, `/members/${id}/history`]) {
      expect(JSON.stringify((await send("staffer", "GET", path)).body), path).not.toContain(
        "ABOUT YOU"
      );
    }
    expect(await status("staffer", "PATCH", `/members/${id}/notes`, { notes: "" })).toBe(403);
    expect((await owner("GET", `/members/${id}`)).member.notes).toBe("ABOUT YOU");
  });

  it("limits CAD activity to CAD things the caller can open", async () => {
    await hire("reader", { permissions: ["cad.access", "cad.records.read"] });
    const activity = (user: string, type: string, id: string) =>
      send(user, "GET", `/cad/activity?objectType=${type}&objectId=${id}`);
    const { member } = world.memberIds;
    for (const type of ["community_membership", "document", "constructor"]) {
      expect((await activity("reader", type, member)).status, type).toBe(403);
    }
    const { call } = await owner("POST", "/cad/calls", { type: "10-50", description: "PRIVATE" });
    expect((await activity("reader", "cad_call", call.id)).status).toBe(403);
    const { status: code, body } = await activity("officer", "cad_call", call.id);
    expect(code).toBe(200);
    expect(body.entries).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain("PRIVATE");
  });

  it("keeps drafts out of a published document's history", async () => {
    const { document } = await owner("POST", "/documents", {
      title: "Handbook",
      body: "draft",
      status: "draft",
      visibility: "staff"
    });
    const path = `/documents/${document.id}`;
    await owner("PATCH", path, { body: "first", status: "published", visibility: "members" });
    await owner("PATCH", path, { status: "draft", body: "rework" });
    await owner("PATCH", path, { status: "published", body: "second" });

    const versions = async (user: string) =>
      (await send(user, "GET", `${path}/versions`)).body.versions.map((v: any) => v.version);
    expect(await versions("member")).toEqual([4, 2]);
    expect(await versions("owner")).toEqual([4, 3, 2, 1]);
    expect(await status("member", "GET", `${path}/versions/1`)).toBe(404);
    expect(await status("member", "GET", `${path}/versions/2`)).toBe(200);
  });

  it("answers the same for private and unknown slugs", async () => {
    for (const kind of ["documents", "announcements"]) {
      await owner("POST", `/${kind}`, { title: "Staff plans", visibility: "staff" });
      for (const method of ["GET", "PATCH", "DELETE"] as const) {
        const [hidden, unknown] = await Promise.all([
          send("member", method, `/${kind}/staff-plans`),
          send("member", method, `/${kind}/nothing-here`)
        ]);
        expect(hidden, `${method} ${kind}`).toEqual(unknown);
      }
    }
  });
});

describe("input", () => {
  it("only takes images uploaded to the site", async () => {
    const register = (url: string) =>
      status("member", "POST", "/images", {
        scope: "character_photo",
        url,
        subjectType: "membership",
        subjectId: world.memberIds.member
      });
    for (const url of ["https://evil.example/a.png", "javascript:alert(1)", "/images/../api/x"]) {
      expect(await register(url), url).toBe(400);
    }
    expect(await register("/images/uploads/2026/a.png")).toBe(200);
    const character = { displayName: "Jo", idPhotoUrl: "https://evil.example/a.png" };
    expect(await status("member", "POST", "/characters", character)).toBe(400);
    const iconUrl = "https://evil.example/a.png";
    expect(await status("owner", "PATCH", `/departments/${world.patrol.id}`, { iconUrl })).toBe(400);
    expect(await status("owner", "PATCH", `/ranks/${world.rankIds.officer}`, { iconUrl })).toBe(400);
  });

  it("answers 404 for ids that can't exist", async () => {
    expect(await status("owner", "GET", "/ranks/abc")).toBe(404);
    expect(await status("owner", "POST", "/members/abc/ban")).toBe(404);
    expect(await status("owner", "DELETE", `/departments/${world.patrol.id}/members/abc`)).toBe(404);
    expect(await status("member", "POST", "/my-applications/abc/withdraw")).toBe(404);
  });

  it("only saves time zones that exist", async () => {
    expect(await status("owner", "PATCH", "/community", { timezone: "Not/AZone" })).toBe(400);
    expect(await status("owner", "PATCH", "/community", { timezone: "Europe/Lisbon" })).toBe(200);
  });
});
