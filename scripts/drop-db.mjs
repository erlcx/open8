import "dotenv/config";
import { Client } from "pg";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required to create the database.");
}

const targetUrl = new URL(databaseUrl);
const databaseName = targetUrl.pathname.slice(1);

if (!databaseName) {
  throw new Error("DATABASE_URL must include a database name.");
}

function quoteIdentifier(identifier) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

async function connectToMaintenanceDatabase(name) {
  const url = new URL(databaseUrl);
  url.pathname = `/${name}`;

  const client = new Client({
    connectionString: url.toString()
  });

  await client.connect();
  return client;
}

let client;

try {
  try {
    client = await connectToMaintenanceDatabase("postgres");
  } catch {
    client = await connectToMaintenanceDatabase("template1");
  }

  const exists = await client.query("select 1 from pg_database where datname = $1", [
    databaseName
  ]);

  if (exists.rowCount > 0) {
    await client.query(`drop database ${quoteIdentifier(databaseName)}`);
  } else {
    console.log(`Database "${databaseName}" does not exist.`);
  }
} finally {
  await client?.end();
}
