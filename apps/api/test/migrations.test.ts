import { readdirSync, readFileSync } from "node:fs";
import { schema } from "@openten8/db";
import { generateDrizzleJson } from "drizzle-kit/api";
import { expect, it } from "vitest";

const META = new URL("../migrations/meta/", import.meta.url);

it("has a migration for every schema change (run `pnpm db:generate`)", () => {
  const latest = readdirSync(META).filter((name) => name.endsWith("_snapshot.json")).sort().at(-1);
  const migrated = JSON.parse(readFileSync(new URL(latest!, META), "utf8"));
  const current = JSON.parse(JSON.stringify(generateDrizzleJson(schema, migrated.prevId)));
  expect({ ...current, id: migrated.id }).toEqual(migrated);
});
