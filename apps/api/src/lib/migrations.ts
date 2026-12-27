import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db } from "@openten8/db";

/** Bring the database up to this version's schema. Does nothing when it already is. */
export async function runMigrations(folder: URL) {
  await migrate(db, { migrationsFolder: fileURLToPath(folder) });
}
