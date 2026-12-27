import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createGzip } from "node:zlib";

const buildDir = join(fileURLToPath(new URL("..", import.meta.url)), "build");
const port = Number(process.env.PORT ?? 4173);
const products = new Set(["cms", "cad", "radio"]);
const compressibleTypes = new Set([".css", ".html", ".js", ".json", ".svg"]);

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};

function safeJoin(root, requestPath) {
  const resolved = normalize(join(root, requestPath));
  return resolved === root || resolved.startsWith(`${root}${sep}`) ? resolved : null;
}

async function isFile(path) {
  if (!path) return false;
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

function sendFile(request, response, path) {
  const extension = extname(path);
  response.statusCode = 200;
  response.setHeader("Content-Type", contentTypes[extension] ?? "application/octet-stream");
  response.setHeader(
    "Cache-Control",
    extension === ".html" ? "no-cache" : path.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "public, max-age=3600"
  );
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  const stream = createReadStream(path);
  stream.on("error", () => {
    if (!response.headersSent) {
      response.statusCode = 503;
      response.end("Web artifact is being rebuilt");
      return;
    }
    response.destroy();
  });
  if (
    compressibleTypes.has(extension) &&
    request.headers["accept-encoding"]?.includes("gzip")
  ) {
    response.setHeader("Content-Encoding", "gzip");
    response.setHeader("Vary", "Accept-Encoding");
    stream.pipe(createGzip()).pipe(response);
    return;
  }
  stream.pipe(response);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("X-Frame-Options", "DENY");

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.statusCode = 405;
    response.setHeader("Allow", "GET, HEAD");
    response.end("Method not allowed");
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.statusCode = 400;
    response.end("Malformed URL");
    return;
  }

  if (pathname === "/health") {
    const entries = await Promise.all(
      ["launcher", "cms", "cad", "radio"].map((entry) =>
        isFile(join(buildDir, entry, "index.html"))
      )
    );
    const ok = entries.every(Boolean);
    response.statusCode = ok ? 200 : 503;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.end(
      request.method === "HEAD"
        ? undefined
        : JSON.stringify({ ok, service: "open8-web", bundles: entries.filter(Boolean).length })
    );
    return;
  }

  const segments = pathname.split("/").filter(Boolean);
  const product = segments[0];

  if (products.has(product) && pathname === `/${product}`) {
    response.statusCode = 308;
    response.setHeader("Location", `/${product}/${url.search}`);
    response.end();
    return;
  }

  if (products.has(product)) {
    const root = join(buildDir, product);
    const relativePath = segments.slice(1).join("/");
    const requestedFile = safeJoin(root, relativePath);
    if (await isFile(requestedFile)) {
      sendFile(request, response, requestedFile);
      return;
    }
    if (extname(relativePath)) {
      response.statusCode = 404;
      response.end("Not found");
      return;
    }
    sendFile(request, response, join(root, "index.html"));
    return;
  }

  const launcherRoot = join(buildDir, "launcher");
  const launcherFile = safeJoin(launcherRoot, pathname.slice(1));
  if (await isFile(launcherFile)) {
    sendFile(request, response, launcherFile);
    return;
  }
  if (pathname === "/" || pathname === "/login") {
    sendFile(request, response, join(launcherRoot, "index.html"));
    return;
  }

  response.statusCode = 404;
  response.setHeader("Content-Type", "text/plain; charset=utf-8");
  response.end("Not found");
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Open8 combined web host listening on http://localhost:${port}`);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
