/** Sends `/api/…` and friends to the services, the way the site does in production. */
const ports = { api: 4000, auth: 4001, images: 4002, live: 4004 };

export const serviceProxy = Object.fromEntries(
  Object.entries(ports).map(([path, port]) => [
    `^/${path}/`,
    {
      target: `http://127.0.0.1:${port}`,
      ws: true,
      rewrite: (url: string) => url.slice(path.length + 1)
    }
  ])
);
