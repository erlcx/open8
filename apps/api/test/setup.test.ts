import { afterAll, beforeAll, expect, it } from "vitest";

import { startApi, type TestApi } from "./harness";

let api: TestApi;

beforeAll(async () => {
  api = await startApi();
  await api.signUp("owner");
  await api.signUp("visitor");
});

afterAll(() => api?.stop());

const setUp = (user: string, name = "Test County") =>
  api.call(user, "POST", "/v1/community", { name });

it("tells everyone the site is waiting, and the owner that they can set it up", async () => {
  const landing = async (user: string) =>
    (await api.call(user, "GET", "/v1/community/public")).body;
  expect(await landing("visitor")).toEqual({
    community: null,
    canSetUp: false,
    robloxUserId: "roblox-visitor"
  });
  expect(await landing("owner")).toMatchObject({ community: null, canSetUp: true });
  expect((await api.call("owner", "GET", "/v1/community")).status).toBe(404);
  expect((await api.call(null, "GET", "/v1/branding")).body).toEqual({ branding: null });
});

it("lets only OWNER_ROBLOX_ID claim the site", async () => {
  expect((await setUp("visitor")).status).toBe(403);
  expect(
    (await api.call("owner", "POST", "/v1/community", { name: "Test County", radioEnabled: false }))
      .status
  ).toBe(200);
  const { body } = await api.call("owner", "GET", "/v1/community");
  expect(body.viewer.isOwner).toBe(true);
  expect(body.community).toMatchObject({ cadEnabled: true, radioEnabled: false });
});

it("holds one community", async () => {
  expect((await setUp("owner", "Second County")).status).toBe(409);
  expect((await api.call("owner", "GET", "/v1/community")).body.community.name).toBe("Test County");
});

it("shows the branding to anyone, and only the branding", async () => {
  const save = (accentColor: string | null) =>
    api.call("owner", "PATCH", "/v1/community", { accentColor });
  // It ends up in a stylesheet, so nothing but a hex colour gets through.
  expect((await save("red; background: url(//evil)")).status).toBe(400);
  expect((await save("#1d4ed8")).status).toBe(200);
  expect((await api.call(null, "GET", "/v1/branding")).body).toEqual({
    branding: { name: "Test County", logoUrl: null, accentColor: "#1d4ed8" }
  });

  expect((await save(null)).status).toBe(200);
  expect((await api.call(null, "GET", "/v1/branding")).body.branding.accentColor).toBeNull();
});

it("keeps uploads without the site's address", async () => {
  const save = (logoUrl: string) => api.call("owner", "PATCH", "/v1/community", { logoUrl });
  for (const link of ["/images/2026/logo.png", "https://example.com/logo.png"]) {
    expect((await save(link)).status, link).toBe(200);
  }
  for (const link of ["/api/v1/me", "//evil.example/logo.png", "/images/a.png\"onerror", "javascript:1"]) {
    expect((await save(link)).status, link).toBe(400);
  }
});

it("limits each visitor on their own, not the proxy in front", async () => {
  const visit = async (address: string) =>
    (
      await api.app.inject({
        url: "/v1/me",
        headers: { cookie: "as=visitor", "x-forwarded-for": address }
      })
    ).statusCode;
  for (let i = 0; i < 30; i++) expect(await visit("198.51.100.1")).toBe(200);
  expect(await visit("198.51.100.1")).toBe(429);
  expect(await visit("198.51.100.2")).toBe(200);
});

it("tells non-members when the community is invite-only", async () => {
  await api.must("owner", "PATCH", "/v1/community", { discordInviteUrl: "https://discord.gg/test" });
  const { status, body } = await api.call("visitor", "GET", "/v1/community/public");
  expect(status).toBe(200);
  expect(body.community).toMatchObject({
    name: "Test County",
    accessMode: "private",
    discordInviteUrl: "https://discord.gg/test"
  });
  expect(body.viewer.isMember).toBe(false);
  expect((await api.call("visitor", "POST", "/v1/join")).status).toBe(403);
});
