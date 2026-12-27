import { spawn } from "node:child_process";

let livekit;
try {
  const config = await import("../packages/service-config/src/index.ts");
  livekit = config.livekitCredentials();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const children = [];

function stop(exitCode) {
  process.exitCode = exitCode;
  for (const child of children) child.kill("SIGTERM");
}

/** Run one part. If any part stops, everything does, and Docker starts it all again. */
function run(name, command, args, env = {}) {
  const child = spawn(command, args, { stdio: "inherit", env: { ...process.env, ...env } });
  children.push(child);
  const ended = (reason) => {
    if (process.exitCode === undefined) {
      console.error(`${name} stopped (${reason})`);
      stop(1);
    }
  };
  child.on("error", (error) => ended(error.message));
  child.on("exit", (code, signal) => ended(signal ?? `code ${code}`));
}

process.on("SIGTERM", () => stop(0));
process.on("SIGINT", () => stop(0));

if (process.argv[2] === "voice") {
  const address = process.env.VOICE_IP;
  run("LiveKit", "livekit-server", [], {
    // LiveKit reads YAML, and JSON is YAML.
    LIVEKIT_CONFIG: JSON.stringify({
      port: 7880,
      rtc: {
        tcp_port: 7881,
        udp_port: 7882,
        ...(address ? { node_ip: address } : { use_external_ip: true })
      },
      keys: { [livekit.key]: livekit.secret },
      webhook: { api_key: livekit.key, urls: ["http://open8:4000/v1/radio/webhook"] }
    })
  });
} else {
  const ports = { api: 4000, auth: 4001, cdn: 4002, bot: 4003, integrations: 4004 };
  const start = (service) =>
    run(service, "node", [`apps/${service}/dist/server.js`], { PORT: String(ports[service]) });

  // The others call the API as soon as they start, and it may be updating the database first.
  start("cdn");
  start("api");
  const apiIsUp = () => fetch(`http://127.0.0.1:${ports.api}/health`).then((r) => r.ok, () => false);
  while (!(await apiIsUp())) {
    if (process.exitCode !== undefined) await new Promise(() => {});
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  start("auth");
  start("bot");
  start("integrations");
  run("web", "node", ["apps/web/scripts/serve.mjs"], { PORT: "4173" });

  // PORT means something in front already handles HTTPS: Railway, nginx, a tunnel.
  const { PORT, OPEN8_URL, LIVEKIT_WS_URL } = process.env;
  const site = new URL(OPEN8_URL);
  const publicHttps = site.protocol === "https:" && site.hostname !== "localhost";
  run("Caddy", "caddy", ["run", "--config", "docker/Caddyfile", "--adapter", "caddyfile"], {
    SITE_ADDRESS: PORT ? `:${PORT}` : site.origin,
    // Only then is the visitor's address taken from X-Forwarded-For. 100.64.0.0/10 is Railway.
    TRUSTED_PROXIES: PORT ? "private_ranges 100.64.0.0/10" : "127.0.0.1/32",
    VOICE_SERVER: process.env.LIVEKIT_HOST_URL || "http://127.0.0.1:7880",
    VOICE_ORIGINS: voiceOrigins(LIVEKIT_WS_URL),
    HSTS: publicHttps ? "max-age=31536000" : ""
  });
}

/** Where browsers may connect for voice, besides this address. */
function voiceOrigins(address) {
  if (!address) return "";
  const url = new URL(address);
  // LiveKit Cloud moves people to the nearest region, which has a domain of its own.
  const host = url.host.replace(/^.+(\.livekit\.cloud)$/, "*$1");
  const secure = url.protocol === "wss:" || url.protocol === "https:";
  return secure ? `wss://${host} https://${host}` : `ws://${host} http://${host}`;
}
