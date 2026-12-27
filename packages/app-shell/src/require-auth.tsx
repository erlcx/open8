import { Navigate, Outlet } from "react-router-dom";
import { ErrorState, LoadingState } from "@open8/ui";

import { useSession } from "./auth";

/** Gate for authenticated routes. Redirects to /login when there is no session. */
export function RequireAuth() {
  const { data: session, isPending, refetch } = useSession();

  if (isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingState label="Loading your session…" />
      </div>
    );
  }

  // No answer from the auth service. Signing in again wouldn't help.
  if (session === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <ErrorState
          title="Couldn't check your sign-in"
          description="Open8 isn't responding. You may still be signed in."
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  if (!session) {
    // React Router strips the basename from useLocation(). Read the browser URL
    // directly so product prefixes such as /cms survive the authentication trip.
    const callbackURL = `${window.location.origin}${window.location.pathname}${window.location.search}${window.location.hash}`;
    return <Navigate to={`/login?callbackURL=${encodeURIComponent(callbackURL)}`} replace />;
  }

  return <Outlet />;
}
