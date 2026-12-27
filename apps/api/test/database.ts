import "../src/lib/load-env";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const server = new URL(
  process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres"
);

// Tests create and drop databases, so they refuse to run against a remote server.
if (!LOCAL_HOSTS.has(server.hostname)) {
  throw new Error("API tests need DATABASE_URL to point at a local PostgreSQL server");
}

export const testDatabaseName = `openten8_test_${process.pid}`;

export function databaseUrl(name: string) {
  const url = new URL(server);
  url.pathname = `/${name}`;
  return url.toString();
}

export const testDatabaseUrl = databaseUrl(testDatabaseName);
