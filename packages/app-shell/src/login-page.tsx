import { useState, type ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle, Button, Input, Label, cn, withImageSize } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { useAuthActions } from "./auth";
import { Brand, useBranding } from "./branding";
import type { ProductKey } from "./products";

/** The source code of the version you run, which the AGPL says its users must be offered. */
const SOURCE_URL = "https://github.com/erlcx/open8";

export interface LoginPageProps {
  /** Which product is being signed in to; left out by the launcher and the desktop shell. */
  product?: ProductKey;
  /** Line under the wordmark, shown until the community is set up. */
  tagline: string;
  /** The app's wordmark, shown until the community is set up. */
  logoUrl: string;
  /** Show the dev-only fake-login form (true only in `vite dev`). */
  devLoginEnabled: boolean;
  /**
   * Drive sign-in yourself instead of navigating to the auth service. The desktop
   * shell passes its IPC handlers here: its login opens the system browser and
   * completes over a deep link, so it can't use the web navigation flow — but it
   * must not fork the page either.
   */
  onRobloxLogin?: () => void;
  onDevLogin?: (robloxId: string, username: string) => void;
  /** Externally-owned error message (only with the handler overrides). */
  error?: string | null;
  /** Externally-owned in-flight state for the Roblox button. */
  busy?: boolean;
  /** Externally-owned in-flight state for the developer form. */
  devBusy?: boolean;
  /** Extra content under the sign-in actions (e.g. "finish in your browser"). */
  children?: ReactNode;
  /**
   * Root layout classes. Defaults to a full-viewport page; the desktop shell passes
   * its own height because the page sits inside the shell's chrome, under a titlebar.
   */
  className?: string;
}

/**
 * Shared sign-in page for the product apps AND the desktop shell. It carries the
 * community's brand, or the injected Open8 one until there is a community. With no
 * handler overrides it drives the web auth flow itself.
 */
export function LoginPage(props: LoginPageProps) {
  return props.onRobloxLogin ? <LoginPageView {...props} /> : <WebLoginPage {...props} />;
}

/** The web apps' flow: navigate to the auth service, surface `?authError=`. */
function WebLoginPage(props: LoginPageProps) {
  const { signInWithRoblox, signInAsDev } = useAuthActions();
  const { callbackURL, failed } = loginRequest();
  const [error, setError] = useState(failed ? "Sign-in failed. Please try again." : null);
  const [submitting, setSubmitting] = useState(false);

  function handleRobloxLogin() {
    setError(null);
    setSubmitting(true);
    try {
      signInWithRoblox(callbackURL);
    } catch (err) {
      setError(errorMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <LoginPageView
      {...props}
      error={error}
      busy={submitting}
      onRobloxLogin={handleRobloxLogin}
      onDevLogin={(id, username) => signInAsDev(id, username, callbackURL)}
      onErrorClear={() => setError(null)}
    />
  );
}

function LoginPageView({
  product,
  tagline,
  logoUrl,
  devLoginEnabled,
  onRobloxLogin,
  onDevLogin,
  error,
  busy,
  devBusy,
  children,
  className,
  onErrorClear
}: LoginPageProps & { onErrorClear?: () => void }) {
  const [devMode, setDevMode] = useState(false);
  const branding = useBranding();

  return (
    <div
      className={cn(
        "grid bg-background text-foreground lg:grid-cols-2",
        className ?? "min-h-screen"
      )}
    >
      {/* Sign-in column */}
      <div className="flex flex-col px-6 py-8 sm:px-12 lg:px-20">
        <header className="flex items-center">
          <Brand product={product} wordmarkUrl={logoUrl} />
        </header>

        <div className="flex flex-1 flex-col justify-center py-10">
          <div className="w-full max-w-sm">
            <h1 className="text-3xl font-semibold tracking-heading">Sign in</h1>

            <div className="mt-8 space-y-4">
              {error ? (
                <Alert variant="destructive">
                  <AlertTitle>Sign-in failed</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              ) : null}

              {devMode ? (
                <DevLoginForm onSubmit={onDevLogin} busy={devBusy} />
              ) : (
                <Button onClick={() => onRobloxLogin?.()} loading={busy} className="w-full">
                  Continue with Roblox
                </Button>
              )}

              {children}

              {devLoginEnabled ? (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => {
                      onErrorClear?.();
                      setDevMode((value) => !value);
                    }}
                    className="text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
                  >
                    {devMode ? "Sign in with Roblox" : "Developer login"}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <footer className="text-xs text-muted-foreground">
          <a
            href={SOURCE_URL}
            target="_blank"
            rel="noreferrer"
            className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            Powered by Open8
          </a>
        </footer>
      </div>

      {/* Brand column (lg+). */}
      <div className="relative hidden overflow-hidden border-l border-border bg-card lg:flex lg:items-center lg:justify-center">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(hsl(var(--border) / 0.5) 1px, transparent 1px), linear-gradient(90deg, hsl(var(--border) / 0.5) 1px, transparent 1px)",
            backgroundSize: "44px 44px",
            WebkitMaskImage: "radial-gradient(circle at 50% 40%, black, transparent 72%)",
            maskImage: "radial-gradient(circle at 50% 40%, black, transparent 72%)"
          }}
        />
        <div className="relative flex max-w-md flex-col items-center px-12 text-center">
          {branding ? (
            <>
              {branding.logoUrl ? (
                <img
                  src={withImageSize(branding.logoUrl, "md")}
                  alt=""
                  className="mb-8 size-32 object-cover"
                />
              ) : null}
              <p className="text-balance text-3xl font-semibold tracking-heading">{branding.name}</p>
            </>
          ) : branding === null ? (
            <>
              <img src={logoUrl} alt="" className="h-16 w-auto" />
              <p className="mt-8 text-pretty text-muted-foreground">{tagline}</p>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * Dev-only fake login form, toggled from the sign-in page. Signs in as an
 * arbitrary Roblox id + username so the account can then be invited (members
 * invite by username).
 */
function DevLoginForm({
  onSubmit,
  busy
}: {
  onSubmit?: (robloxId: string, username: string) => void;
  busy?: boolean;
}) {
  const [id, setId] = useState("");
  const [username, setUsername] = useState("");

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedId = id.trim();
    const trimmedUsername = username.trim();
    if (!trimmedId || !trimmedUsername) return;
    onSubmit?.(trimmedId, trimmedUsername);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="dev-roblox-id">Roblox ID</Label>
        <Input
          id="dev-roblox-id"
          value={id}
          onChange={(event) => setId(event.target.value)}
          placeholder="1234567"
          inputMode="numeric"
          maxLength={80}
          autoComplete="off"
          disabled={busy}
          autoFocus
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="dev-roblox-username">Username</Label>
        <Input
          id="dev-roblox-username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="officer_dan"
          maxLength={80}
          autoComplete="off"
          disabled={busy}
        />
      </div>
      <Button
        type="submit"
        variant="outline"
        className="w-full"
        loading={busy}
        disabled={!id.trim() || !username.trim()}
      >
        Sign in as fake account
      </Button>
    </form>
  );
}

/**
 * Where to go after signing in, and whether the last try failed. The auth service adds
 * `authError` to the page it returns to, which sends people back here with that page as
 * the callback.
 */
function loginRequest() {
  const search = new URLSearchParams(window.location.search);
  const wanted = search.get("callbackURL") || ".";
  const here = window.location.href;
  const callback = new URL(URL.canParse(wanted, here) ? wanted : ".", here);
  const failed = search.has("authError") || callback.searchParams.has("authError");
  callback.searchParams.delete("authError");
  return { callbackURL: callback.toString(), failed };
}
