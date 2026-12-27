import { afterAll, beforeAll, expect, it } from "vitest";
import { db, schema } from "@open8/db";

import { startApi, type TestApi } from "./harness";

const ERLC_EDGES = { worldMinX: -100, worldMaxX: 100, worldMinZ: -50, worldMaxZ: 50 };

let api: TestApi;

beforeAll(async () => {
  api = await startApi();
  await api.signUp("owner");
  await api.must("owner", "POST", "/v1/community", { name: "Test County", accessMode: "public" });
  await db
    .insert(schema.platformImageAssets)
    .values({
      id: "erlc-map",
      label: "ER:LC map",
      url: "/images/system/erlc-map/1.webp",
      cdnKey: "system/erlc-map/1.webp",
      contentType: "image/webp",
      version: "1",
      hash: "0",
      purposes: ["cad_map"],
      metadata: { mapCalibration: ERLC_EDGES }
    })
    .onConflictDoUpdate({
      target: schema.platformImageAssets.id,
      set: { metadata: { mapCalibration: ERLC_EDGES } }
    });
});

afterAll(() => api?.stop());

const mapInCad = async () => (await api.must("owner", "GET", "/v1/cad/access")).cad.map;
const save = (map: object) => api.must("owner", "PATCH", "/v1/cad/settings", { map });

it("uses the ER:LC map's own edges until the community corrects them", async () => {
  expect(await mapInCad()).toMatchObject({ calibration: ERLC_EDGES, calibrationSource: "platform" });

  const corrected = { ...ERLC_EDGES, worldMinX: -120 };
  await save({ source: "erlc_default", calibration: corrected });
  expect(await mapInCad()).toMatchObject({
    imageUrl: "/images/system/erlc-map/1.webp",
    calibration: corrected,
    calibrationSource: "community"
  });

  await save({ source: "erlc_default", calibration: null });
  expect(await mapInCad()).toMatchObject({ calibration: ERLC_EDGES, calibrationSource: "platform" });
});

it("takes a picture without edges to cover the same area", async () => {
  await save({ source: "custom", imageUrl: "/images/cad/own.png", calibration: null });
  expect(await mapInCad()).toMatchObject({
    source: "custom",
    imageUrl: "/images/cad/own.png",
    calibration: ERLC_EDGES,
    calibrationSource: "platform"
  });
  // The settings page still has the ER:LC map, to switch back to.
  const { erlcMap } = await api.must("owner", "GET", "/v1/cad/settings");
  expect(erlcMap).toEqual({ imageUrl: "/images/system/erlc-map/1.webp", calibration: ERLC_EDGES });
});
