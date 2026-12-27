import { createContext, useContext, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

export interface AuthSession {
  user: {
    id: string;
    name: string;
    email: string | null;
    image?: string | null;
  };
  session: {
    id: string;
    userId: string;
    expiresAt: string;
  };
  account: {
    id: string;
    displayName: string;
    email: string | null;
    robloxUserId: string | null;
    robloxUsername: string | null;
    discordUserId: string | null;
    discordUsername: string | null;
  };
}

interface AuthContextValue {
  /** Base URL of the auth service (apps/auth), without a trailing slash. */
  authUrl: string;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Provides the auth service URL to the session hooks below, so the shared
 * client stays free of any app's env module. Mount inside `QueryClientProvider`.
 */
export function AuthProvider({ authUrl, children }: { authUrl: string; children: ReactNode }) {
  return <AuthContext.Provider value={{ authUrl }}>{children}</AuthContext.Provider>;
}

function useAuthContext() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("Auth hooks must be used within an <AuthProvider>.");
  }
  return ctx;
}

async function fetchSession(authUrl: string) {
  const response = await fetch(`${authUrl}/session`, {
    credentials: "include"
  });

  if (response.status === 401) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`Session request failed with status ${response.status}`);
  }

  return (await response.json()) as AuthSession;
}

export function useSession() {
  const { authUrl } = useAuthContext();

  return useQuery({
    queryKey: ["auth", "session"],
    queryFn: () => fetchSession(authUrl),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false
  });
}

export function useSignOut() {
  const { authUrl } = useAuthContext();
  const queryClient = useQueryClient();

  return async () => {
    await fetch(`${authUrl}/logout`, {
      method: "POST",
      credentials: "include"
    });

    await queryClient.invalidateQueries({ queryKey: ["auth", "session"] });
  };
}

/** Sign-in redirects, bound to the provider's auth service URL. */
export function useAuthActions() {
  const { authUrl } = useAuthContext();

  return {
    signInWithRoblox(callbackURL: string) {
      const query = new URLSearchParams({ callbackURL });
      window.location.href = `${authUrl}/login?${query}`;
    },
    /**
     * Dev-only: sign in as an arbitrary Roblox id/username via the auth service's
     * gated `/dev/login`. A top-level navigation so the session cookie is set
     * first-party, exactly like the real OAuth flow.
     */
    signInAsDev(id: string, username: string, callbackURL: string) {
      const query = new URLSearchParams({ id, username, callbackURL });
      window.location.href = `${authUrl}/dev/login?${query}`;
    }
  };
}
