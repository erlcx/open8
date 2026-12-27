import type { IncomingMessage, ServerResponse } from "node:http";

type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;

/** The slice of Vite's dev/preview server this plugin touches. Typed structurally so
 *  this repo-level file doesn't need `vite` resolvable outside the apps. */
type MiddlewareServer = { middlewares: { use: (fn: Middleware) => unknown } };

/**
 * Vite only redirects `/` to a configured `base`; a request for the base without its
 * trailing slash (`/cms`) falls through to the "did you mean to visit /cms/ instead?"
 * 404. This plugin redirects that bare path — on both the dev and preview servers —
 * so `/cms`, `/cad`, `/radio` and friends load like any other URL.
 */
export function baseRedirect(base: string) {
  const withSlash = base.endsWith("/") ? base : `${base}/`;
  const bare = withSlash.slice(0, -1);

  const middleware: Middleware = (req, res, next) => {
    const url = req.url ?? "/";
    const queryAt = url.indexOf("?");
    const pathname = queryAt === -1 ? url : url.slice(0, queryAt);
    if (pathname !== bare) {
      next();
      return;
    }
    const query = queryAt === -1 ? "" : url.slice(queryAt);
    res.writeHead(302, { Location: `${withSlash}${query}` });
    res.end();
  };

  return {
    name: "openten8:base-redirect",
    // Registering here (rather than in a returned callback) puts the middleware ahead
    // of Vite's own base middleware, which is what emits the 404.
    configureServer(server: MiddlewareServer) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server: MiddlewareServer) {
      server.middlewares.use(middleware);
    }
  };
}
