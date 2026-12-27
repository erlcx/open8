import { afterAll, beforeAll, expect, it } from "vitest";
import { db } from "@open8/db";

import { startApi, type TestApi } from "./harness";

let api: TestApi;

beforeAll(async () => {
  api = await startApi();
  await api.signUp("owner");
  await api.signUp("applicant");
});

afterAll(() => api?.stop());

const setUp = (body: object) =>
  api.call("owner", "POST", "/v1/community", { name: "Test County", ...body });

it("refuses departments and ranks it doesn't have, without leaving anything behind", async () => {
  const police = { template: "police", name: "Metro Police", shortName: "MPD" };
  expect((await setUp({ departments: [{ ...police, template: "pirates" }] })).status).toBe(400);
  expect((await setUp({ departments: [police, police] })).status).toBe(400);
  expect(
    (await setUp({ departments: [police], owner: { department: "police", rank: "Admiral" } })).status
  ).toBe(400);
  expect(await db.query.community.findMany()).toEqual([]);
});

it("starts with the chosen departments, and the owner in theirs", async () => {
  const { body } = await api.call("owner", "GET", "/v1/department-templates");
  expect(body.departments).toContainEqual(
    expect.objectContaining({
      key: "police",
      callsignFormat: "1A-NN",
      ranks: expect.arrayContaining([expect.objectContaining({ name: "Chief of Police" })])
    })
  );

  const { status } = await setUp({
    accessMode: "application",
    departments: [
      { template: "police", name: "Metro Police", shortName: "MPD" },
      { template: "fire", name: "Fire & EMS", shortName: "FD" }
    ],
    owner: { department: "police", rank: "Chief of Police" }
  });
  expect(status).toBe(200);

  const home = (await api.call("owner", "GET", "/v1/home")).body;
  expect(home.me.departments).toMatchObject([
    { name: "Metro Police", shortName: "MPD", callsign: "1A-01", rank: { name: "Chief of Police" } }
  ]);
  expect(home.checklist).toEqual({
    departments: true,
    members: false,
    discord: false,
    gameServer: false,
    onDuty: false,
    radio: false
  });

  expect(await db.query.licenseTypes.findMany()).toHaveLength(2);
  expect((await db.query.datasetEntries.findMany()).length).toBeGreaterThan(10);
  const fields = await db.query.recordFieldDefinitions.findMany();
  // Citations and the like look their charge up in the penal code.
  expect(fields.some((field) => field.type === "lookup")).toBe(true);
  expect((await db.query.radioChannels.findMany()).map((channel) => channel.name)).toContain(
    "Fireground"
  );
});

it("can be applied to straight away", async () => {
  const { forms } = (await api.call("applicant", "GET", "/v1/apply")).body;
  expect(forms).toMatchObject([{ title: "Join Test County" }]);
  const apply = `/v1/apply/${forms[0].slug}`;
  const values = { age: 17, time_zone: "UTC", experience: "years", why: "I like it here" };
  expect((await api.call("applicant", "POST", apply, { values: { ...values, age: 3 } })).status).toBe(400);
  expect((await api.call("applicant", "POST", apply, { values })).status).toBe(200);
  expect((await api.call("owner", "GET", "/v1/home")).body.applicationsWaiting).toBe(1);
});

it("tells the applicant what staff wrote to them, and nothing staff wrote to each other", async () => {
  const [{ id }] = (await api.call("owner", "GET", "/v1/application-responses")).body.responses;
  const news = async () => (await api.call("applicant", "GET", "/v1/my-applications")).body.responses[0];

  await api.must("owner", "POST", `/v1/application-responses/${id}/status`, {
    status: "interview",
    note: "Seems young",
    message: "Friday at 8?"
  });
  expect(await news()).toMatchObject({ status: "interview", message: "Friday at 8?" });

  await api.must("owner", "POST", `/v1/application-responses/${id}/deny`, {
    reason: "Seems young",
    message: "Try again in the summer."
  });
  expect(await news()).toMatchObject({ status: "denied", message: "Try again in the summer." });
  expect(JSON.stringify(await news())).not.toContain("young");
  expect((await api.call("owner", "GET", "/v1/home")).body.applicationsWaiting).toBe(0);
});

it("hides the checklist for good", async () => {
  await api.must("owner", "PATCH", "/v1/community", { settings: { setupChecklistHidden: true } });
  expect((await api.call("owner", "GET", "/v1/home")).body.checklist).toBeNull();
});
