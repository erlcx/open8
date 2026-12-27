import type { QueryClient } from "@tanstack/react-query";

/**
 * Everything the CMS caches about the community is keyed `["community", …]`,
 * including the community detail itself. Account-level queries (the session, linked
 * accounts) sit outside it, so refreshing the community leaves those alone.
 */
export const communityKeys = {
  scope: ["community"] as const,
  detail: () => ["community", "detail"] as const,
  public: () => ["community", "public"] as const
};

/**
 * Refresh everything cached for the community. This is the invalidation every
 * mutation in the CMS uses: entity lists and the community detail (which carries
 * the member and department counts) live under the same scope, so a create or a
 * delete has to move both.
 */
export function invalidateCommunity(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: communityKeys.scope });
}
