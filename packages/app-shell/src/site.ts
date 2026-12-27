/**
 * Every part of OpenTen8 answers under the same address, so the web apps need no
 * configuration. Under `pnpm dev` Vite passes these paths on to the services
 * (`scripts/vite-services.ts`), and each product has its own dev server.
 */
function productUrl(product: "cms" | "cad" | "radio", devPort: number) {
  return import.meta.env.DEV
    ? `http://${window.location.hostname}:${devPort}/${product}`
    : `/${product}`;
}

export const site = {
  apiUrl: "/api",
  authUrl: "/auth",
  cdnUrl: "/images",
  /** Game integration service: live game state, and where ER:LC sends its webhooks. */
  integrationsUrl: "/live",
  cmsUrl: productUrl("cms", 5174),
  cadUrl: productUrl("cad", 5175),
  radioUrl: productUrl("radio", 5177),
  /**
   * Show the dev-only fake-login form on the sign-in page. True only in `vite
   * dev`; stripped from production builds. The auth service must also have
   * `AUTH_DEV_LOGIN=true` for the form to actually mint a session.
   */
  devLoginEnabled: import.meta.env.DEV
};

/** The full address of a WebSocket route, which browsers don't accept as a bare path. */
export function websocketUrl(path: string): string {
  return new URL(path, window.location.origin.replace(/^http/, "ws")).toString();
}
