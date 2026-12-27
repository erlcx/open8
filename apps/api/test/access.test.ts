import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { startApi, type TestApi } from "./harness";
import { createWorld, type Role, type World } from "./world";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

/** Anyone signed in may use these: they are how people join. */
const OPEN_TO_NON_MEMBERS = new Set([
  "GET /me",
  "GET /community/public",
  "GET /department-templates",
  "GET /join/:code",
  "POST /join",
  "GET /apply",
  "GET /apply/:formRef",
  "POST /apply/:formRef",
  "GET /my-applications",
  "POST /my-applications/:responseId/withdraw"
]);

/** Decided by OWNER_ROBLOX_ID rather than membership; see setup.test.ts. */
const SETUP = "POST /community";

/** Verified by a signature or signed state instead of a session, or public. */
const NO_SESSION = new Set(["/radio/webhook", "/discord/installed", "/branding"]);

const everyMember: Role[] = ["owner", "admin", "auditor", "lead", "officer", "member"];
const admins: Role[] = ["owner", "admin"];
const cadUsers: Role[] = [...admins, "officer"];

/** Who can read each list. Every other active member gets a 403. */
const readers: Record<string, Role[]> = {
  "/community": everyMember,
  "/home": everyMember,
  "/departments": [...admins, "lead"],
  "/members": admins,
  "/my-activity": everyMember,
  "/hours": admins,
  "/leave": admins,
  "/pending-members": admins,
  "/warnings": [...admins, "lead"],
  "/warnings/people": [...admins, "lead"],
  "/my-warnings": everyMember,
  "/join-links": admins,
  "/ranks": admins,
  "/record-schemas/:recordType": admins,
  "/datasets": admins,
  "/templates": admins,
  "/license-types": admins,
  // These list the caller's own entries unless they can read everyone's.
  "/characters": everyMember,
  "/vehicles": everyMember,
  "/licenses": everyMember,
  "/records/:recordType": everyMember,
  "/applications": [...admins, "lead"],
  "/application-responses": [...admins, "lead"],
  "/documents": everyMember,
  "/documents/audience-options": admins,
  "/announcements": everyMember,
  "/announcements/audience-options": admins,
  "/audit-logs": [...admins, "auditor"],
  "/audit-logs/filters": [...admins, "auditor"],
  "/media-library": admins,
  "/discord": admins,
  "/discord/events": admins,
  "/discord/mappings": admins,
  "/integrations": admins,
  "/status": admins,
  // Answers "what may I do", so it works for members without CAD access.
  "/cad/access": everyMember,
  "/cad/bootstrap": everyMember,
  "/cad/settings": admins,
  "/cad/settings/players": admins,
  "/cad/members": admins,
  "/cad/civilians": cadUsers,
  "/cad/character-names": cadUsers,
  "/cad/vehicles": cadUsers,
  "/cad/records/:recordType": cadUsers,
  "/cad/units": cadUsers,
  "/cad/calls": cadUsers,
  "/cad/bolos": cadUsers,
  "/cad/search": cadUsers,
  "/cad/incidents": cadUsers,
  "/cad/history": cadUsers,
  "/radio/channels": cadUsers
};

/** Lists that need a query string or outside configuration before they answer 200. */
const NEEDS_MORE_INPUT = new Set([
  "/images",
  "/cad/activity",
  "/discord/install-url"
]);

let api: TestApi;
let world: World;

beforeAll(async () => {
  api = await startApi();
  world = await createWorld(api);
});

afterAll(() => api?.stop());

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Every HTTP route the API registered, minus the automatic HEAD/OPTIONS ones. */
function registeredRoutes() {
  return api.routes.flatMap((route) => {
    if ("websocket" in route && route.websocket) return [];
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    return methods
      .filter((method) => method !== "HEAD" && method !== "OPTIONS")
      .map((method) => ({ method: method as Method, url: route.url }));
  });
}

/** The routes browsers call, with paths relative to `/v1`. */
const publicRoutes = () =>
  registeredRoutes()
    .filter((route) => route.url.startsWith("/v1/"))
    .map((route) => ({ method: route.method, path: route.url.slice("/v1".length) }));

const fill = (path: string) => path.replace(":recordType", "warrant").replace(/:\w+/g, UNKNOWN_ID);

const send = (role: Role | null, method: Method, path: string, body?: object) =>
  api.call(role, method, `/v1${fill(path)}`, body ?? (method === "GET" ? undefined : {}));

describe("every route", () => {
  it("needs a session", async () => {
    const open: string[] = [];
    for (const { method, path } of publicRoutes()) {
      if (NO_SESSION.has(path)) continue;
      const { status } = await send(null, method, path);
      if (status !== 401) open.push(`${method} ${path} → ${status}`);
    }
    expect(open).toEqual([]);
  });

  it("needs the shared secret when internal", async () => {
    const internal = registeredRoutes().filter((route) => route.url.startsWith("/internal/"));
    expect(internal.length).toBeGreaterThan(0);

    const open: string[] = [];
    for (const { method, url } of internal) {
      const { status } = await api.call(
        "owner",
        method,
        fill(url),
        method === "GET" ? undefined : {}
      );
      if (status !== 401 && status !== 403) open.push(`${method} ${url} → ${status}`);
    }
    expect(open).toEqual([]);
  });

  it.each(["outsider", "suspended", "banned"] as const)("is closed to %s callers", async (role) => {
    const denied = role === "outsider" ? 404 : 403;
    const open: string[] = [];
    for (const { method, path } of publicRoutes()) {
      const route = `${method} ${path}`;
      if (NO_SESSION.has(path) || OPEN_TO_NON_MEMBERS.has(route) || route === SETUP) continue;
      const { status } = await send(role, method, path);
      // Some writes validate the body first, so an empty one may be a 400 instead.
      const ok = method === "GET" ? status === denied : status === denied || status === 400;
      if (!ok) open.push(`${route} → ${status}`);
    }
    expect(open).toEqual([]);
  });
});

describe("lists", () => {
  it("covers every list route", () => {
    const lists = publicRoutes()
      .filter(({ method, path }) => method === "GET" && !/:(?!recordType)/.test(path))
      .map(({ path }) => path)
      .filter(
        (path) =>
          !OPEN_TO_NON_MEMBERS.has(`GET ${path}`) &&
          !NO_SESSION.has(path) &&
          !NEEDS_MORE_INPUT.has(path)
      );
    expect(lists.sort()).toEqual(Object.keys(readers).sort());
  });

  it.each(Object.entries(readers))("%s is readable by the right roles", async (path, allowed) => {
    for (const role of everyMember) {
      const { status } = await send(role, "GET", path);
      expect(status, `${role} GET ${path}`).toBe(allowed.includes(role) ? 200 : 403);
    }
  });
});

it("keeps account activity out of the audit log", async () => {
  // Everyone's sign-up is recorded, including the outsider's.
  const { body } = await send("owner", "GET", "/audit-logs?limit=100");
  expect(body.entries.length).toBeGreaterThan(0);
  expect(body.entries.filter((entry: { area: string }) => entry.area === "auth")).toEqual([]);

  // The people the entries are about are named.
  const people = body.entries.filter(
    (entry: { objectType: string }) => entry.objectType === "community_membership"
  );
  expect(people.length).toBeGreaterThan(0);
  for (const { objectId } of people) {
    expect(body.names[objectId]).toMatchObject({ name: expect.any(String), page: { type: "member" } });
  }

  const { body: filters } = await send("owner", "GET", "/audit-logs/filters");
  expect(filters.actors.map((actor: { displayName: string }) => actor.displayName)).not.toContain(
    "outsider"
  );
});

describe("writes", () => {
  it("lets only community managers change community-wide things", async () => {
    const writes: Array<[Method, string, object]> = [
      ["PATCH", "/community", { description: "Updated" }],
      ["POST", "/departments", { name: "Intruders", shortName: "INT" }],
      ["POST", "/ranks", { name: "Intruder", permissions: [] }],
      ["PATCH", "/cad/settings", { history: { retentionDays: 30 } }],
      ["POST", "/radio/channels", { name: "Intruder" }],
      ["POST", `/members/${world.memberIds.member}/suspend`, {}]
    ];
    for (const [method, path, body] of writes) {
      for (const role of ["auditor", "lead", "officer", "member"] as const) {
        const { status } = await send(role, method, path, body);
        expect(status, `${role} ${method} ${path}`).toBe(403);
      }
    }

    expect((await send("admin", "PATCH", "/community", { description: "Updated" })).status).toBe(
      200
    );
    expect((await send("admin", "POST", "/radio/channels", { name: "Main" })).status).toBe(200);
  });

  it("keeps ownership with the owner", async () => {
    const { body } = await send("owner", "GET", `/members/${world.memberIds.admin}`);
    const transfer = { targetAccountId: body.member.accountId };
    expect((await send("admin", "POST", "/community/transfer-ownership", transfer)).status).toBe(
      403
    );

    const { body: roster } = await send("owner", "GET", "/members");
    const owner = roster.members.find((m: { displayName: string }) => m.displayName === "owner");
    expect((await send("admin", "POST", `/members/${owner.id}/ban`, {})).status).toBe(403);
  });
});

describe("department authority", () => {
  it("stops at the edge of the department", async () => {
    const rename = { description: "Updated" };
    expect((await send("lead", "PATCH", `/departments/${world.patrol.id}`, rename)).status).toBe(
      200
    );
    expect((await send("lead", "PATCH", `/departments/${world.fire.id}`, rename)).status).toBe(403);
    expect((await send("officer", "PATCH", `/departments/${world.patrol.id}`, rename)).status).toBe(
      403
    );
  });

  it("covers ranks inside the department only", async () => {
    const rank = (departmentId?: string) => ({ name: "Sergeant", permissions: [], departmentId });
    expect((await send("lead", "POST", "/ranks", rank(world.patrol.id))).status).toBe(200);
    expect((await send("lead", "POST", "/ranks", rank(world.fire.id))).status).toBe(403);
    expect((await send("lead", "POST", "/ranks", rank())).status).toBe(403);
  });

  it("can't hand out permissions the lead doesn't hold", async () => {
    const escalate = {
      name: "Dispatcher",
      departmentId: world.patrol.id,
      permissions: ["cad.dispatch"]
    };
    expect((await send("lead", "POST", "/ranks", escalate)).status).toBe(403);
    expect((await send("owner", "POST", "/ranks", escalate)).status).toBe(200);
  });

  it("can't put a community-wide permission on a department rank", async () => {
    const { status, body } = await send("owner", "POST", "/ranks", {
      name: "Archivist",
      departmentId: world.patrol.id,
      permissions: ["cms.audit.read"]
    });
    expect(status).toBe(400);
    expect(body.error.message).toContain("can only be granted by a community rank");
  });
});

describe("view as rank", () => {
  const viewAs = (role: Role, rankId: string, method: Method, path: string, body?: object) =>
    api.app.inject({
      method,
      url: `/v1${path}`,
      headers: { cookie: `as=${role}`, "x-open8-view-as": rankId },
      ...(body ? { payload: body } : {})
    });

  it("shows an admin exactly what the rank sees, read-only", async () => {
    const { auditor } = world.rankIds;
    expect((await viewAs("owner", auditor, "GET", "/audit-logs")).statusCode).toBe(200);
    expect((await viewAs("owner", auditor, "GET", "/members")).statusCode).toBe(403);
    expect(
      (await viewAs("owner", auditor, "PATCH", "/community", { description: "x" })).statusCode
    ).toBe(403);
  });

  it("does nothing for members who can't preview", async () => {
    const { admin } = world.rankIds;
    expect((await viewAs("member", admin, "GET", "/members")).statusCode).toBe(403);
  });
});

describe("live sockets", () => {
  it.each([
    ["/cad/realtime", "dispatch.snapshot"],
    ["/radio/realtime", "presence.snapshot"]
  ])("%s only opens for members with access", async (path, snapshot) => {
    expect(await api.connect("officer", `/v1${path}`)).toBe(snapshot);
    for (const role of ["member", "banned", "outsider", null] as const) {
      expect(await api.connect(role, `/v1${path}`), String(role)).toBe(1008);
    }
  });
});
