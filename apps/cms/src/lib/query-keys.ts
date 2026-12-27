import type { QueryClient, QueryKey } from "@tanstack/react-query";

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
 *
 * An edit returns the promise from `onSuccess`: the form then stays open until the new values
 * are on the page, so reopening it can't start from the old ones.
 */
export function invalidateCommunity(queryClient: QueryClient) {
  return queryClient.invalidateQueries({ queryKey: communityKeys.scope });
}

/**
 * After deleting something: refresh everything but its own page, which is still open for a
 * moment and would only be told that it's gone.
 */
export function invalidateAfterDelete(queryClient: QueryClient, ...deleted: QueryKey[]) {
  for (const queryKey of deleted) {
    void queryClient.invalidateQueries({ queryKey, refetchType: "none" });
  }
  const gone = new Set(deleted.flatMap((queryKey) => queryClient.getQueryCache().findAll({ queryKey })));
  return queryClient.invalidateQueries({
    queryKey: communityKeys.scope,
    predicate: (query) => !gone.has(query)
  });
}
