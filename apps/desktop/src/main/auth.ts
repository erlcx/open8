import { createHash, randomBytes } from "node:crypto";
import { net, shell } from "electron";

import type { AuthState } from "../shared/contract";
import { APP_PROTOCOL } from "./app-metadata";
import { servers, type Server } from "./servers";
import {
  clearBrowsingData,
  probeSession,
  serverLogout,
  setSessionCookie
} from "./session";

/** Abandon a login the browser never completed after this long. */
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * How often a signed-in shell re-checks its session. The shell runs for days in the
 * tray, so a start-up-only probe let an expired session sit behind chrome that still
 * claimed to be signed in, with three product views quietly bouncing to a login page.
 */
const REVALIDATE_INTERVAL_MS = 10 * 60 * 1000;

function base64url(buffer: Buffer): string {
  return buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Desktop login always runs in the system browser (never an embedded OAuth window).
 * The shell mints a PKCE verifier, opens the auth service's initiate URL, and waits
 * for an `open8://auth/callback?code=…` deep link, then redeems code + verifier for the
 * session. The verifier never leaves this process; the browser only ever sees the
 * public challenge, so a malicious page can't complete a login it didn't start.
 */
export class AuthController {
  private state: AuthState = { status: "loading" };
  private listeners = new Set<(s: AuthState) => void>();
  private verifier: string | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private revalidateTimer: ReturnType<typeof setInterval> | null = null;
  private revalidating = false;

  getState(): AuthState {
    return this.state;
  }

  subscribe(listener: (s: AuthState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(state: AuthState) {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }

  /** Another community was opened: drop the old one's state and look at the new one's. */
  async serverChanged(): Promise<void> {
    this.clearTimeout();
    this.verifier = null;
    this.set({ status: "loading" });
    await this.refresh();
  }

  /** False once another community was opened while a request was still running. */
  private isOpen(server: Server): boolean {
    return servers().active()?.url === server.url;
  }

  /** Probe the existing partition cookie on startup (persist: survives restarts). */
  async refresh(): Promise<void> {
    const server = servers().active();
    if (!server) return this.set({ status: "no-community" });
    const probe = await probeSession(server);
    if (!this.isOpen(server)) return;
    if (probe.status === "ok") this.set({ status: "logged-in", user: probe.user });
    else if (probe.status === "unauthorized") this.set({ status: "logged-out" });
    else this.set({ status: "unreachable" });
    this.startRevalidation();
  }

  /**
   * Re-probe a signed-in session (window focus + a slow interval). A transport
   * failure is NOT a sign-out — only an explicit 401 drops the shell to logged-out,
   * so a flaky network never throws the user out of a live voice session.
   */
  async revalidate(): Promise<void> {
    if (this.revalidating) return;
    if (this.state.status !== "logged-in" && this.state.status !== "unreachable") return;
    const server = servers().active();
    if (!server) return;
    this.revalidating = true;
    try {
      const probe = await probeSession(server);
      if (!this.isOpen(server)) return;
      if (probe.status === "ok") this.set({ status: "logged-in", user: probe.user });
      else if (probe.status === "unauthorized") this.sessionLost();
    } finally {
      this.revalidating = false;
    }
  }

  /**
   * The session is gone (a 401, or a product view redirected to the auth service's
   * own login page inside its WebContentsView). Drop to the shell's sign-in screen
   * instead of leaving a web login page rendering inside a product tab.
   */
  sessionLost(): void {
    if (this.state.status !== "logged-in") return;
    this.set({ status: "logged-out", error: "Your session expired. Sign in again." });
  }

  private startRevalidation(): void {
    if (this.revalidateTimer) return;
    const timer = setInterval(() => void this.revalidate(), REVALIDATE_INTERVAL_MS);
    // Never let the update timer be the reason the process stays alive.
    timer.unref?.();
    this.revalidateTimer = timer;
  }

  /** Start a browser login: generate PKCE, open the initiate URL, arm the timeout. */
  login(): void {
    const server = servers().active();
    if (!server) return;
    this.verifier = base64url(randomBytes(32));
    const challenge = base64url(createHash("sha256").update(this.verifier).digest());
    this.set({ status: "logging-in", method: "roblox" });

    const url = new URL(`${server.authUrl}/desktop/login/initiate`);
    url.searchParams.set("challenge", challenge);
    url.searchParams.set("method", "S256");
    void shell.openExternal(url.toString());

    this.armTimeout();
  }

  /** Dev-only direct login; the auth service remains the authority on availability. */
  async devLogin(id: string, username: string): Promise<void> {
    const trimmedId = id.trim();
    const trimmedUsername = username.trim();
    if (!trimmedId || !trimmedUsername) {
      this.set({ status: "logged-out", error: "Enter a Roblox ID and username." });
      return;
    }
    const server = servers().active();
    if (!server) return;

    this.verifier = null;
    this.set({ status: "logging-in", method: "developer" });
    try {
      const response = await net.fetch(`${server.authUrl}/desktop/login/dev`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: trimmedId, username: trimmedUsername })
      });
      if (!this.isOpen(server)) return;
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null;
        this.set({
          status: "logged-out",
          error:
            response.status === 404
              ? "Developer login is not enabled on the auth server."
              : payload?.error ?? "Developer login failed."
        });
        return;
      }

      const payload = (await response.json()) as { token: string; expiresInSeconds: number };
      await setSessionCookie(server, payload.token, payload.expiresInSeconds);
      await this.refresh();
    } catch {
      if (!this.isOpen(server)) return;
      this.set({ status: "logged-out", error: "Couldn't reach the login service." });
    }
  }

  cancel(): void {
    this.clearTimeout();
    this.verifier = null;
    this.set({ status: "logged-out" });
  }

  private armTimeout() {
    this.clearTimeout();
    this.timeout = setTimeout(() => {
      if (this.state.status === "logging-in") {
        this.verifier = null;
        this.set({ status: "logged-out", error: "Login timed out. Try again." });
      }
    }, LOGIN_TIMEOUT_MS);
  }

  private clearTimeout() {
    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }
  }

  /** Handle an `open8://auth/callback?code=…` deep link (cold-start or running). */
  async handleDeepLink(rawUrl: string): Promise<void> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return;
    }
    if (parsed.protocol !== `${APP_PROTOCOL}:`) return;
    // Accept open8://auth/callback — host or path may carry "auth/callback".
    const isCallback =
      parsed.hostname === "auth" || parsed.pathname.replace(/^\/+/, "").startsWith("auth");
    if (!isCallback) return;

    // Any web page can open this link. Unless a login is waiting for it, it's stale or
    // not ours, and must not change anything.
    const server = servers().active();
    const verifier = this.verifier;
    if (!server || !verifier) return;

    const code = parsed.searchParams.get("code");
    this.clearTimeout();
    if (parsed.searchParams.has("error") || !code) {
      this.verifier = null;
      this.set({ status: "logged-out", error: "Login was cancelled or failed." });
      return;
    }
    await this.redeem(server, code, verifier);
  }

  private async redeem(server: Server, code: string, verifier: string): Promise<void> {
    try {
      const response = await net.fetch(`${server.authUrl}/desktop/login/redeem`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, verifier })
      });
      // Cancelled, or another community was opened, while this was running.
      if (this.verifier !== verifier) return;
      if (!response.ok) {
        this.verifier = null;
        this.set({ status: "logged-out", error: "Couldn't complete login. Try again." });
        return;
      }
      const payload = (await response.json()) as { token: string; expiresInSeconds: number };
      await setSessionCookie(server, payload.token, payload.expiresInSeconds);
      this.verifier = null;
      await this.refresh();
    } catch {
      if (this.verifier !== verifier) return;
      this.verifier = null;
      this.set({ status: "logged-out", error: "Couldn't reach the login service." });
    }
  }

  async logout(): Promise<void> {
    const server = servers().active();
    if (!server) return;
    await serverLogout(server);
    // Everything the partition kept for this account goes, not only the cookie —
    // otherwise the next person to sign in on this machine inherits their Radio
    // devices, volumes and cached data.
    await clearBrowsingData(server);
    if (!this.isOpen(server)) return;
    this.verifier = null;
    this.set({ status: "logged-out" });
  }
}

export const auth = new AuthController();
