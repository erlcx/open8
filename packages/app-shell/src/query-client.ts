import { ApiError } from "@open8/api-client";
import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";

/** The shared React Query client configuration used by every product app. */
export function createQueryClient() {
  // The session may have ended. Ask again, and RequireAuth shows the login page if it has.
  function onError(error: unknown) {
    if (error instanceof ApiError && error.status === 401) {
      void client.invalidateQueries({ queryKey: ["auth", "session"] }, { cancelRefetch: false });
    }
  }

  const client = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        // Asking again doesn't change a refusal.
        retry: (failures, error) =>
          failures < 1 && !(error instanceof ApiError && error.status < 500)
      }
    }
  });
  return client;
}
