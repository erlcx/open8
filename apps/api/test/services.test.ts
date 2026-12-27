import { internalSecret } from "@open8/service-config";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { startApi, type TestApi } from "./harness";

let api: TestApi;

beforeAll(async () => {
  api = await startApi();
  for (const name of ["owner", "visitor", "applicant"]) await api.signUp(name);
});

afterAll(() => api?.stop());

async function canUpload(name: string) {
  const response = await api.app.inject({
    url: `/internal/auth/users/roblox-${name}/can-upload`,
    headers: { "x-internal-secret": internalSecret }
  });
  expect(response.statusCode).toBe(200);
  return response.json().allowed;
}

it("lets only the owner store images before the site is set up", async () => {
  expect(await canUpload("owner")).toBe(true);
  expect(await canUpload("visitor")).toBe(false);
});

it("lets members store images, until they're suspended", async () => {
  await api.must("owner", "POST", "/v1/community", { name: "Test County", accessMode: "public" });
  expect(await canUpload("visitor")).toBe(false);

  const { member } = await api.must("visitor", "POST", "/v1/join");
  expect(await canUpload("visitor")).toBe(true);
  await api.must("owner", "POST", `/v1/members/${member.id}/suspend`);
  expect(await canUpload("visitor")).toBe(false);
});

it("lets applicants store images while a form asks for one", async () => {
  await api.must("owner", "PATCH", "/v1/community", { accessMode: "application" });
  expect(await canUpload("applicant")).toBe(false);

  const { db, schema } = await import("@open8/db");
  const [form] = await db
    .insert(schema.applicationForms)
    .values({ kind: "community", title: "Join us", slug: "join-us", status: "open" })
    .returning();
  await db.insert(schema.recordFieldDefinitions).values({
    recordType: "application_form",
    targetId: form.id,
    key: "avatar",
    label: "Your avatar",
    type: "image"
  });
  expect(await canUpload("applicant")).toBe(true);
  expect(await canUpload("visitor")).toBe(false);
});

it("won't start in production with the public voice credentials", async () => {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("OPEN8_SECRET", "0123456789abcdef0123456789abcdef");
  vi.stubEnv("OPEN8_URL", "https://cad.example.com");
  vi.stubEnv("LIVEKIT_API_KEY", "devkey");
  await expect(import("../src/lib/env")).rejects.toThrow("LIVEKIT_API_KEY");
  vi.unstubAllEnvs();
});
