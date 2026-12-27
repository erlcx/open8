import type { CommunityBranding } from "@openten8/types";

import type { ProductId, SavedServer, ServersState } from "../shared/contract";
import { settings } from "./settings-store";

/** Running from `pnpm desktop` rather than a built app. */
export const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);

/** The CMS dev server, which passes `/api`, `/auth` and `/images` on to the services. */
const DEV_SERVER_URL = "http://localhost:5174";

/** Where each part of one community's OpenTen8 answers. */
export interface Server {
  /** Its address, without a path. This is what identifies it. */
  url: string;
  apiUrl: string;
  authUrl: string;
  productUrls: Record<ProductId, string>;
}

function serverAt(url: string): Server {
  const dev = isDev && url === DEV_SERVER_URL;
  return {
    url,
    apiUrl: `${url}/api`,
    authUrl: `${url}/auth`,
    productUrls: {
      cms: `${url}/cms`,
      cad: dev ? "http://localhost:5175/cad" : `${url}/cad`,
      radio: dev ? "http://localhost:5177/radio" : `${url}/radio`
    }
  };
}

/** The communities saved on this computer, and which one is open. */
class ServerStore {
  private saved: SavedServer[];
  private activeUrl: string | null;
  private listeners = new Set<(state: ServersState) => void>();

  constructor() {
    const stored = settings().servers();
    this.saved = stored.saved;
    if (isDev && !this.saved.some((server) => server.url === DEV_SERVER_URL)) {
      this.saved = [{ url: DEV_SERVER_URL, branding: null }, ...this.saved];
    }
    const active = this.saved.find((server) => server.url === stored.activeUrl) ?? this.saved[0];
    this.activeUrl = active?.url ?? null;
  }

  state(): ServersState {
    return { saved: this.saved, activeUrl: this.activeUrl };
  }

  active(): Server | null {
    return this.activeUrl === null ? null : serverAt(this.activeUrl);
  }

  get(url: string): SavedServer | undefined {
    return this.saved.find((server) => server.url === url);
  }

  add(server: SavedServer): void {
    if (this.get(server.url)) this.setBranding(server.url, server.branding);
    else this.change([...this.saved, server], this.activeUrl);
  }

  setBranding(url: string, branding: CommunityBranding | null): void {
    const server = this.get(url);
    if (!server || JSON.stringify(server.branding) === JSON.stringify(branding)) return;
    this.change(
      this.saved.map((entry) => (entry.url === url ? { url, branding } : entry)),
      this.activeUrl
    );
  }

  setActive(url: string): void {
    this.change(this.saved, url);
  }

  /** Forget a community. If it was the open one, the first of the others opens. */
  remove(url: string): Server {
    const rest = this.saved.filter((server) => server.url !== url);
    this.change(rest, this.activeUrl === url ? (rest[0]?.url ?? null) : this.activeUrl);
    return serverAt(url);
  }

  subscribe(listener: (state: ServersState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private change(saved: SavedServer[], activeUrl: string | null): void {
    this.saved = saved;
    this.activeUrl = activeUrl;
    // The dev server is always offered in development, and never in a built app.
    settings().saveServers({
      saved: saved.filter((server) => !isDev || server.url !== DEV_SERVER_URL),
      activeUrl
    });
    for (const listener of this.listeners) listener(this.state());
  }
}

let store: ServerStore | null = null;
/** Lazily created after `app` is ready, like the settings it's stored in. */
export function servers(): ServerStore {
  if (!store) store = new ServerStore();
  return store;
}

/** The full address of a stored image: the server leaves its own address out. */
export function imageUrl(server: { url: string }, stored: string): string {
  return new URL(stored, server.url).href;
}
