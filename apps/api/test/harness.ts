import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { internalSecret } from "@open8/service-config";
import type { FastifyInstance, InjectOptions, RouteOptions } from "fastify";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * Stands in for apps/auth's `GET /session`: the cookie `as=<name>` signs the caller
 * in as that user. The API's own session handling runs unchanged.
 */
async function startAuthStub(signedOut: Set<string>, authReport: object) {
  const server = createServer((request, response) => {
    if (request.url === "/internal/status") {
      response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify(authReport));
      return;
    }
    const name = /(?:^|;\s*)as=([\w-]+)/.exec(request.headers.cookie ?? "")?.[1];
    if (!name || signedOut.has(name)) {
      response.writeHead(401).end();
      return;
    }
    response.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        user: { id: `roblox-${name}`, name, email: null, image: null },
        session: { id: `session-${name}`, userId: `roblox-${name}`, expiresAt: "2999-01-01" }
      })
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

/** Boot the API on an empty database. */
export async function startApi() {
  const signedOut = new Set<string>();
  /** What the auth service says about its settings; tests may change it. */
  const authReport = { missing: [], linkMissing: ["DISCORD_CLIENT_SECRET"], problem: null };
  const auth = await startAuthStub(signedOut, authReport);
  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${(auth.address() as AddressInfo).port}`;

  // Imported late: env.ts reads AUTH_SERVICE_URL when it loads.
  const { buildApp } = await import("../src/app");
  const { pool } = await import("@open8/db");

  const { rows } = await pool.query("select tablename from pg_tables where schemaname = 'public'");
  await pool.query(`truncate ${rows.map((row) => `"${row.tablename}"`).join(", ")}`);

  const routes: RouteOptions[] = [];
  const app: FastifyInstance = await buildApp({
    logger: { level: "error" },
    prepare: (instance) => instance.addHook("onRoute", (route) => void routes.push(route))
  });
  await app.ready();

  /** Create a user's account the way apps/auth does after a Roblox sign-in. */
  async function signUp(name: string) {
    const response = await app.inject({
      method: "POST",
      url: "/internal/auth/login",
      headers: { "x-internal-secret": internalSecret },
      payload: { profile: { id: `roblox-${name}`, name } }
    });
    if (response.statusCode !== 200) {
      throw new Error(`sign-up of ${name} → ${response.statusCode} ${response.body}`);
    }
  }

  /** Call the API as a user, or signed out when `user` is null. */
  async function call(user: string | null, method: Method, url: string, body?: object) {
    const options: InjectOptions = {
      method,
      url,
      headers: user ? { cookie: `as=${user}` } : {},
      ...(body ? { payload: body } : {})
    };
    const response = await app.inject(options);
    const isJson = String(response.headers["content-type"]).includes("json");
    return { status: response.statusCode, body: isJson ? response.json() : response.body };
  }

  /** Like {@link call}, but a setup step: anything but a 200 is a failure. */
  async function must(user: string, method: Method, url: string, body?: object) {
    const response = await call(user, method, url, body);
    if (response.status !== 200) {
      throw new Error(
        `${user} ${method} ${url} → ${response.status} ${JSON.stringify(response.body)}`
      );
    }
    return response.body;
  }

  /**
   * Open a live socket as a user. Resolves with the first message's type, or the close
   * code when the API hangs up.
   */
  async function connect(user: string | null, path: string) {
    const socket = await app.injectWS(path, {
      headers: user ? { cookie: `as=${user}` } : {},
      // A simulated socket has no address of its own, and the API reads the caller's.
      socket: { remoteAddress: "127.0.0.1" } as Socket
    });
    return new Promise<string | number>((resolve) => {
      socket.on("message", (data) => {
        resolve(JSON.parse(data.toString()).type);
        socket.terminate();
      });
      socket.on("close", (code) => resolve(code));
    });
  }

  async function stop() {
    await app.close();
    await pool.end();
    auth.close();
  }

  return { app, routes, signUp, signedOut, authReport, call, must, connect, stop };
}

export type TestApi = Awaited<ReturnType<typeof startApi>>;
