import { useState, type ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle, Button, CommunityCrest, Input, Label, cn } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { useAuthActions } from "./auth";
import { useBranding } from "./branding";
import { PRODUCT_LABEL, type ProductKey } from "./products";
import { site } from "./site";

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
  error?: ReactNode;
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
  const { callbackURL, authError } = loginRequest();
  const [error, setError] = useState<ReactNode>(authError ? signInError(authError) : null);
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
        "flex flex-col bg-background px-6 text-foreground",
        className ?? "min-h-screen"
      )}
    >
      <main className="mx-auto flex w-full max-w-xs flex-1 flex-col justify-center py-10">
        {branding ? (
          <>
            <CommunityCrest
              name={branding.name}
              logoUrl={branding.logoUrl}
              className="size-16 rounded-lg text-3xl"
            />
            <h1 className="mt-6 text-balance text-2xl font-bold leading-[30px]">{branding.name}</h1>
            <p className="mt-1 text-muted-foreground">
              Sign in{product ? ` to the ${PRODUCT_LABEL[product]}` : ""} with the Roblox account you
              play on.
            </p>
          </>
        ) : branding === null ? (
          <>
            <img src={logoUrl} alt="Open8" className="h-9 w-auto self-start" />
            <h1 className="mt-6 text-2xl font-bold leading-[30px]">Sign in</h1>
            <p className="mt-1 text-pretty text-muted-foreground">{tagline}</p>
          </>
        ) : null}

        <div className="mt-6 space-y-4">
          {error ? (
            <Alert variant="destructive">
              <AlertTitle>Sign-in failed</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {devMode ? (
            <DevLoginForm onSubmit={onDevLogin} busy={devBusy} />
          ) : (
            <Button onClick={() => onRobloxLogin?.()} loading={busy} size="lg" className="w-full">
              Continue with Roblox
            </Button>
          )}

          {children}

          {devLoginEnabled ? (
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
          ) : null}
        </div>
      </main>

      <footer className="mx-auto w-full max-w-xs pb-6 text-center text-xs text-muted-foreground">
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
 * Where to go after signing in, and why the last try failed, if it did. The auth service adds
 * `authError` to the page it returns to, which sends people back here with that page as
 * the callback.
 */
function loginRequest() {
  const search = new URLSearchParams(window.location.search);
  const wanted = search.get("callbackURL") || ".";
  const here = window.location.href;
  const callback = new URL(URL.canParse(wanted, here) ? wanted : ".", here);
  const authError = search.get("authError") ?? callback.searchParams.get("authError");
  callback.searchParams.delete("authError");
  return { callbackURL: callback.toString(), authError };
}

function signInError(reason: string) {
  if (reason !== "not_set_up") return "Please try again.";
  const redirectUrl = new URL(`${site.authUrl}/callback`, window.location.origin);
  return (
    <>
      Roblox sign-in isn't set up yet. If this is your site, create an OAuth 2.0 app on the{" "}
      <a
        href="https://create.roblox.com/dashboard/credentials"
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-4"
      >
        Roblox Creator Dashboard
      </a>{" "}
      with the openid and profile scopes and this redirect URL:
      <code className="my-2 block select-all break-all">{redirectUrl.toString()}</code>
      Then add its ROBLOX_CLIENT_ID and ROBLOX_CLIENT_SECRET to your server's settings and restart it.
    </>
  );
}
