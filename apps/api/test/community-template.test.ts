import { afterAll, beforeAll, expect, it } from "vitest";
import { db } from "@open8/db";

import { startApi, type TestApi } from "./harness";

let api: TestApi;

beforeAll(async () => {
  api = await startApi();
  await api.signUp("owner");
});

afterAll(() => api?.stop());

it("sets the site up with everything in the chosen template", async () => {
  await api.must("owner", "POST", "/v1/community", {
    name: "Test County",
    communityTemplateKey: "full-first-response"
  });
  expect(await db.query.departments.findMany()).toHaveLength(2);
  expect(await db.query.licenseTypes.findMany()).toHaveLength(2);
  expect((await db.query.datasetEntries.findMany()).length).toBeGreaterThan(10);
  const fields = await db.query.recordFieldDefinitions.findMany();
  // Citations and the like look their charge up in the penal code.
  expect(fields.some((field) => field.type === "lookup")).toBe(true);
});
