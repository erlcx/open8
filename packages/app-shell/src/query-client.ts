import { QueryClient } from "@tanstack/react-query";

/** The shared React Query client configuration used by every product app. */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        retry: 1
      }
    }
  });
}
