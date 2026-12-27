import { afterAll, beforeAll, expect, it } from "vitest";

import { startApi, type TestApi } from "./harness";
import { createWorld, type World } from "./world";

interface Entry {
  action: string;
  objectId: string;
  actor: { displayName: string; membershipId: string | null } | null;
}

let api: TestApi;
let world: World;

beforeAll(async () => {
  api = await startApi();
  world = await createWorld(api);
});

afterAll(() => api?.stop());

const read = (query: string) => api.must("auditor", "GET", `/v1/audit-logs?${query}`);
const actions = ({ entries }: { entries: Entry[] }) => entries.map(({ action }) => action);

it("shows what mentions a member as well as what's about them", async () => {
  const { entries, names } = await read(`objectId=${world.memberIds.officer}`);
  expect(actions({ entries })).toEqual(
    expect.arrayContaining(["member.joined", "department.updated", "rank.updated"])
  );
  expect(names[world.memberIds.officer]).toEqual({
    name: "officer",
    page: { type: "member", id: world.memberIds.officer }
  });
  // Both people in "owner gave officer the rank Officer" have a page to link to.
  expect(entries[0].actor.membershipId).toEqual(expect.any(String));
  expect(names[world.rankIds.officer]).toEqual({ name: "Officer" });
});

it("names what the log is about when nothing happened to it", async () => {
  const { announcement } = await api.must("owner", "POST", "/v1/announcements", { title: "Quiet" });
  const { db, schema } = await import("@open8/db");
  const { eq } = await import("drizzle-orm");
  await db.delete(schema.auditLogs).where(eq(schema.auditLogs.objectId, announcement.id));

  const { total, names } = await read(`objectId=${announcement.id}`);
  expect(total).toBe(0);
  expect(names[announcement.id].name).toBe("Quiet");
});

it("finds entries by the names in them", async () => {
  const byActor = await read("q=OWNER");
  expect(byActor.total).toBeGreaterThan(0);

  const byShortName = await read("q=ptl");
  expect(actions(byShortName)).toContain("department.created");
  expect(actions(byShortName)).toContain("department.updated");
  expect(actions(byShortName)).not.toContain("community.created");

  expect((await read("q=nobody-by-this-name")).total).toBe(0);
  // Not wildcards.
  expect((await read("q=%25")).total).toBe(0);
  expect((await read("q=_")).total).toBe(0);
});

it("finds entries by what happened, in the words the client uses", async () => {
  const banned = await read("q=banned&qActions=member.banned");
  expect(actions(banned)).toContain("member.banned");
  expect((await api.call("auditor", "GET", "/v1/audit-logs?q=x&qActions=nope")).status).toBe(400);
});

it("stops linking to things that were deleted, but still names them", async () => {
  const { document } = await api.must("owner", "POST", "/v1/documents", { title: "Old rules" });
  expect((await read("q=old rules")).names[document.id].page).toEqual({
    type: "document",
    id: document.id
  });
  await api.must("owner", "DELETE", `/v1/documents/${document.slug}`);
  expect((await read("q=old rules")).names[document.id]).toEqual({ name: "Old rules" });
});

it("finds invitations by the name they were sent to", async () => {
  const { db, schema } = await import("@open8/db");
  await db.insert(schema.auditLogs).values({
    area: "member",
    action: "member.invited",
    objectType: "pending_member",
    objectId: "7d5f9c1e-0000-4000-8000-000000000000",
    metadata: { name: "FutureDeputy" }
  });
  expect(actions(await read("q=futuredep"))).toEqual(["member.invited"]);
});

it("says what someone applied to", async () => {
  const { form } = await api.must("owner", "POST", "/v1/applications", {
    title: "Patrol recruitment",
    kind: "community"
  });
  const { db, schema } = await import("@open8/db");
  const officer = await db.query.platformAccounts.findFirst({
    where: (account, { eq }) => eq(account.displayName, "officer")
  });
  const [response] = await db
    .insert(schema.applicationResponses)
    .values({ formId: form.id, applicantAccountId: officer!.id })
    .returning();
  await db.insert(schema.auditLogs).values({
    area: "application",
    action: "application.submitted",
    objectType: "application_response",
    objectId: response.id,
    actorAccountId: officer!.id
  });

  const { names } = await read(`objectId=${response.id}`);
  expect(names[response.id].page).toEqual({ type: "application", id: response.id, formId: form.id });
  expect(names[form.id].name).toBe("Patrol recruitment");
});

it("sends the announcements' text with the list", async () => {
  await api.must("owner", "POST", "/v1/announcements", {
    title: "Patrol night",
    body: "Meet at the station.",
    status: "published"
  });
  const { announcements } = await api.must("member", "GET", "/v1/announcements");
  expect(announcements).toMatchObject([{ title: "Patrol night", body: "Meet at the station." }]);
});
