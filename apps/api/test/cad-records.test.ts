import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PermissionKey } from "@open8/permissions";

import { startApi, type TestApi } from "./harness";

const members: Record<string, PermissionKey[]> = {
  detective: ["cad.access", "cad.records.read"],
  clerk: ["cad.access", "cad.civilians.manage", "cad.vehicles.manage"],
  writer: ["cad.access", "cad.citations.manage"],
  viewer: ["cad.access"]
};

let api: TestApi;
let owned: string;

beforeAll(async () => {
  api = await startApi();
  await api.signUp("owner");
  await api.must("owner", "POST", "/v1/community", {
    name: "Test County",
    timezone: "UTC",
    accessMode: "public"
  });
  for (const [name, permissions] of Object.entries(members)) {
    await api.signUp(name);
    const { member } = await api.must(name, "POST", "/v1/join");
    owned = member.id;
    const { rank } = await api.must("owner", "POST", "/v1/ranks", { name, permissions });
    await api.must("owner", "POST", `/v1/ranks/${rank.id}/members/${member.id}`);
  }
  for (const type of ["citation", "warrant"]) {
    await api.must("owner", "POST", `/v1/record-schemas/${type}/fields`, { label: "Charge", type: "text" });
  }
  await api.must("owner", "POST", "/v1/record-schemas/vehicle/fields", { label: "Make", type: "text" });
  await api.must("owner", "POST", "/v1/record-schemas/vehicle/fields", { label: "Color", type: "text" });
});

afterAll(() => api?.stop());

const character = async (displayName: string) =>
  (await api.must("owner", "POST", "/v1/cad/civilians", { membershipId: owned, displayName })).character;
const vehicle = async (characterId: string, plate: string, values = {}) =>
  (await api.must("owner", "POST", "/v1/cad/vehicles", { characterId, plate, values })).vehicle;
const record = async (type: string, characterId: string, charge: string) =>
  (await api.must("owner", "POST", `/v1/cad/records/${type}`, { characterId, values: { charge } })).record;

describe("records", () => {
  it("put wanted people and flagged vehicles first and say why", async () => {
    const wanted = await character("Tariq Okafor");
    const stolen = await vehicle(wanted.id, "XFL809", { make: "BMW", color: "Red" });
    await vehicle(wanted.id, "XFL810", { make: "BMW", color: "Blue" });
    await character("Maria Alvarez");
    await record("warrant", wanted.id, "Armed robbery");
    await api.must("owner", "POST", `/v1/cad/vehicles/${stolen.id}/flags`, { label: "Stolen" });

    const { characters } = await api.must("detective", "GET", "/v1/cad/civilians");
    expect(characters).toMatchObject([
      { displayName: "Tariq Okafor", hasWarrant: true, hasBolo: false },
      { displayName: "Maria Alvarez", hasWarrant: false }
    ]);
    const { vehicles } = await api.must("detective", "GET", "/v1/cad/vehicles");
    expect(vehicles).toMatchObject([
      { plate: "XFL809", flagLabels: ["Stolen"], hasBolo: false },
      { plate: "XFL810", flagLabels: [] }
    ]);
    const detail = await api.must("detective", "GET", `/v1/cad/vehicles/${stolen.id}`);
    expect(detail.vehicle.character.activeWarrants).toBe(1);

    const plates = async (search: string) =>
      (await api.must("detective", "GET", `/v1/cad/vehicles?search=${encodeURIComponent(search)}`)).vehicles.map(
        ({ plate }: { plate: string }) => plate
      );
    expect(await plates("red bmw")).toEqual(["XFL809"]);
    expect(await plates("okafor blue")).toEqual(["XFL810"]);
    expect(await plates("xfl")).toHaveLength(2);
  });

  it("keep warrants from those who may not read them", async () => {
    const { characters } = await api.must("clerk", "GET", "/v1/cad/civilians?search=tariq");
    expect(characters).toMatchObject([{ hasWarrant: false }]);
    const path = `/v1/cad/civilians/${characters[0].id}`;
    expect((await api.must("clerk", "GET", path)).records).toEqual([]);
    const profile = await api.must("detective", "GET", path);
    expect(profile.records).toMatchObject([{ recordType: "warrant" }]);
    expect(profile.recordFields.warrant).toMatchObject([{ key: "charge" }]);

    const { vehicles } = await api.must("clerk", "GET", "/v1/cad/vehicles?search=xfl809");
    const detail = await api.must("clerk", "GET", `/v1/cad/vehicles/${vehicles[0].id}`);
    expect(detail.vehicle.character.activeWarrants).toBe(0);
  });

  it("are found by what was written, and say who changed them", async () => {
    const speeder = await character("Lena Reyes");
    const { id } = await record("citation", speeder.id, "Speeding");
    await api.must("owner", "POST", `/v1/cad/records/citation/${id}/status`, { status: "paid" });

    const found = async (search: string) =>
      (await api.must("detective", "GET", `/v1/cad/records/citation?search=${search}`)).records.length;
    expect([await found("speed"), await found("lena"), await found("arson")]).toEqual([1, 1, 0]);

    const { entries } = await api.must("detective", "GET", `/v1/cad/activity?objectType=citation&objectId=${id}`);
    expect(entries).toMatchObject([
      { action: "record.updated", metadata: { status: "paid" } },
      { action: "record.created" }
    ]);
    const history = await api.must("detective", "GET", "/v1/cad/history?types=citation");
    expect(history.entries).toMatchObject([
      { characterName: "Lena Reyes", subtitle: "Speeding", status: "paid", startedAt: null }
    ]);
    expect(history.entries[0]).not.toHaveProperty("values");
  });

  it("show a vehicle's flags and notes in its activity", async () => {
    const { vehicles } = await api.must("detective", "GET", "/v1/cad/vehicles?search=xfl809");
    const { id } = vehicles[0];
    await api.must("owner", "POST", `/v1/cad/vehicles/${id}/notes`, { body: "Dented bumper" });
    const { entries } = await api.must("detective", "GET", `/v1/cad/activity?objectType=vehicle&objectId=${id}`);
    expect(entries).toMatchObject([
      { action: "vehicle.note_added" },
      { action: "vehicle.flagged", metadata: { flag: "Stolen" } },
      { action: "vehicle.created" }
    ]);
  });

  it("let someone who only writes them find a character by name and photo", async () => {
    const { id } = await character("Nora Castillo");
    const search = "/v1/cad/character-names?search=castillo";
    expect(await api.must("writer", "GET", search)).toEqual({
      characters: [{ id, displayName: "Nora Castillo", idPhotoUrl: null }]
    });
    expect((await api.must("detective", "GET", search)).characters[0].playedBy).toBeTruthy();
    await api.must("writer", "POST", "/v1/cad/records/citation", { characterId: id, values: {} });

    expect((await api.call("viewer", "GET", search)).status).toBe(403);
    for (const path of ["/v1/cad/civilians", `/v1/cad/civilians/${id}`]) {
      expect((await api.call("writer", "GET", path)).status, path).toBe(403);
    }
  });

  it("let someone who only writes them read the lists their form uses, and no others", async () => {
    const list = async (name: string) =>
      (await api.must("owner", "POST", "/v1/datasets", { name })).dataset.id;
    const [penalCode, other] = [await list("Test penal code"), await list("Informants")];
    await api.must("owner", "POST", "/v1/record-schemas/citation/fields", {
      label: "Offense",
      type: "lookup",
      config: { datasetId: penalCode }
    });
    await api.must("writer", "GET", `/v1/cad/datasets/${penalCode}`);
    expect((await api.call("writer", "GET", `/v1/cad/datasets/${other}`)).status).toBe(403);
    expect((await api.call("viewer", "GET", `/v1/cad/datasets/${penalCode}`)).status).toBe(403);
  });
});
