import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";

import { databaseUrl, testDatabaseName, testDatabaseUrl } from "./database";

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

async function run(url: string, sql: string) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** Give the run its own database, built by the migrations, and drop it afterwards. */
export default async function setup() {
  await run(databaseUrl("postgres"), `create database "${testDatabaseName}"`);
  const pool = new Pool({ connectionString: testDatabaseUrl });
  await migrate(drizzle(pool), { migrationsFolder });
  await pool.end();

  return () => run(databaseUrl("postgres"), `drop database "${testDatabaseName}" with (force)`);
}
