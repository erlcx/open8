import { dialog, net, type MessageBoxOptions } from "electron";
import type { CommunityBranding } from "@open8/types";

import type { AddServerResult } from "../shared/contract";
import { auth } from "./auth";
import { radioState } from "./radio-state";
import { imageUrl, servers } from "./servers";
import { clearBrowsingData, serverLogout } from "./session";
import { windows } from "./window-manager";

const CHECK_TIMEOUT_MS = 10_000;
/** Where plain HTTP never leaves this computer. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const BRANDING_PATH = "/api/v1/branding";

/** Save the community at a typed address and open it. */
export async function addCommunity(input: string): Promise<AddServerResult> {
  const typed = parseAddress(input);
  if (!typed) return { ok: false, error: "Enter an address, like cad.example.com." };

  let response: Response;
  try {
    response = await net.fetch(typed.origin + BRANDING_PATH, {
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
    });
  } catch {
    return {
      ok: false,
      error: `Couldn't reach ${typed.host}. Check the address and your connection.`
    };
  }
  if (response.status >= 500) {
    return { ok: false, error: `${typed.host} isn't working right now. Try again later.` };
  }
  const branding = await readBranding(response);
  if (branding === undefined) return { ok: false, error: `There's no Open8 at ${typed.host}.` };

  // The site may have sent us on, from http to https or to another domain.
  const { origin: url, protocol, hostname } = new URL(response.url || typed.origin);
  if (protocol !== "https:" && !LOCAL_HOSTS.has(hostname)) {
    return { ok: false, error: `${hostname} doesn't use HTTPS, so signing in isn't safe there.` };
  }
  servers().add({ url, branding: withFullLogo(url, branding) });
  await openCommunity(url);
  return { ok: true };
}

export async function openCommunity(url: string): Promise<void> {
  const store = servers();
  const community = store.get(url);
  if (!community || store.active()?.url === url) return;

  if (radioState.get().connected) {
    const confirmed = await confirm({
      buttons: ["Switch & disconnect", "Stay"],
      title: "Leave voice?",
      message: "You're connected to Radio.",
      detail: `Opening ${displayName(community)} disconnects you from the current channel.`
    });
    if (!confirmed) return;
  }
  store.setActive(url);
  await auth.serverChanged();
}

/** Sign out of a community and forget it. */
export async function removeCommunity(url: string): Promise<void> {
  const store = servers();
  const community = store.get(url);
  if (!community) return;

  const wasActive = store.active()?.url === url;
  const inVoice = wasActive && radioState.get().connected;
  const confirmed = await confirm({
    buttons: ["Remove", "Cancel"],
    title: "Remove community?",
    message: `Remove ${displayName(community)} from this computer?`,
    detail: inVoice
      ? "This signs you out and disconnects you from Radio."
      : "This signs you out. You can add it again with its address."
  });
  if (!confirmed) return;

  const removed = store.remove(url);
  // Closes the community's pages first, so they can't write anything back.
  if (wasActive) await auth.serverChanged();
  await serverLogout(removed);
  await clearBrowsingData(removed);
}

/** Pick up a changed name, logo or accent colour. */
export async function refreshBranding(): Promise<void> {
  const url = servers().active()?.url;
  if (!url) return;
  try {
    const response = await net.fetch(url + BRANDING_PATH, {
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
    });
    const branding = await readBranding(response);
    if (branding !== undefined) servers().setBranding(url, withFullLogo(url, branding));
  } catch {
    // Offline: what was saved still stands.
  }
}

/** Accepts what people paste: with or without `https://`, or a link to any page. */
function parseAddress(input: string): URL | null {
  const text = input.trim();
  const isLocal = /^localhost(?=[:/]|$)/i.test(text);
  const address = /^https?:\/\//i.test(text) ? text : `${isLocal ? "http" : "https"}://${text}`;
  try {
    const url = new URL(address);
    return url.hostname ? url : null;
  } catch {
    return null;
  }
}

/** `null` is an Open8 that isn't set up yet, `undefined` something else entirely. */
async function readBranding(response: Response): Promise<CommunityBranding | null | undefined> {
  if (!response.ok) return undefined;
  const body = (await response.json().catch(() => null)) as {
    branding?: Partial<CommunityBranding> | null;
  } | null;
  if (body?.branding === null) return null;
  const branding = body?.branding;
  if (typeof branding?.name !== "string") return undefined;
  return {
    name: branding.name,
    logoUrl: branding.logoUrl ?? null,
    accentColor: branding.accentColor ?? null
  };
}

function withFullLogo(url: string, branding: CommunityBranding | null): CommunityBranding | null {
  return branding?.logoUrl
    ? { ...branding, logoUrl: imageUrl({ url }, branding.logoUrl) }
    : branding;
}

function displayName(community: { url: string; branding: CommunityBranding | null }): string {
  return community.branding?.name ?? new URL(community.url).host;
}

async function confirm(options: Omit<MessageBoxOptions, "type">): Promise<boolean> {
  const question: MessageBoxOptions = { type: "question", defaultId: 1, cancelId: 1, ...options };
  const window = windows.baseWindow;
  const result = window
    ? await dialog.showMessageBox(window, question)
    : await dialog.showMessageBox(question);
  return result.response === 0;
}
