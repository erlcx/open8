import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type CreateRankInput, type RankList, type RankOrderItem, type UpdateRankInput } from "./api";
import { invalidateAfterDelete, invalidateCommunity } from "./query-keys";

const rankKeys = {
  all: () => ["community", "ranks"] as const,
  list: (departmentId?: string) =>
    [...rankKeys.all(), "list", departmentId ?? "all"] as const,
  detail: (rankId: string) =>
    [...rankKeys.all(), "detail", rankId] as const
};

const listQuery = (departmentId?: string) => ({
  queryKey: rankKeys.list(departmentId),
  queryFn: () => api.listRanks(departmentId)
});

/** A department's ranks, highest first, or every rank without one. */
export function useRanks(departmentId?: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    ...listQuery(departmentId),
    enabled: options.enabled ?? true,
    select: ({ ranks }: RankList) => ranks.slice().sort((a, b) => a.position - b.position)
  });
}

/** The permissions the viewer has themselves, and so may put on a rank there. */
export function useGrantablePermissions(departmentId?: string) {
  return useQuery({ ...listQuery(departmentId), select: ({ grantable }: RankList) => grantable });
}

export function useRank(rankId: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: rankKeys.detail(rankId),
    queryFn: () => api.getRank(rankId),
    enabled: options.enabled ?? true
  });
}

export function useCreateRank() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRankInput) => api.createRank(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateRank(rankId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateRankInput) => api.updateRank(rankId, input),
    onSuccess: () => invalidateCommunity(queryClient)
  });
}

/**
 * Reordering is optimistic. A rank ladder is reordered by clicking an arrow
 * several times in a row, and waiting a round trip between each click (with every
 * arrow on the table disabled meanwhile) made a five-rank ladder a chore. Write
 * the new positions into the cache immediately and roll back if the server says no.
 */
export function useReorderRanks() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ranks: RankOrderItem[]) => api.reorderRanks(ranks),
    onMutate: async (order: RankOrderItem[]) => {
      await queryClient.cancelQueries({ queryKey: rankKeys.all() });
      const positions = new Map(order.map((item) => [item.rankId, item.position]));
      const previous = queryClient.getQueriesData({ queryKey: rankKeys.all() });

      for (const [key, data] of previous) {
        // The same prefix also covers rank *detail* queries, which aren't lists.
        const list = data as Partial<RankList> | undefined;
        if (!list?.ranks) continue;
        queryClient.setQueryData(key, {
          ...list,
          ranks: list.ranks.map((rank) => ({ ...rank, position: positions.get(rank.id) ?? rank.position }))
        });
      }
      return { previous };
    },
    onError: (_error, _order, context) => {
      for (const [key, data] of context?.previous ?? []) {
        queryClient.setQueryData(key, data);
      }
    },
    onSettled: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useDeleteRank() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (rankId: string) => api.deleteRank(rankId),
    onSuccess: (_result, rankId) => {
      invalidateAfterDelete(queryClient, rankKeys.detail(rankId));
    }
  });
}

/** Give someone a rank in place of the one they have on that ladder, or only take it away. */
export function useSetRank() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, from, to }: { membershipId: string; from: string | null; to: string | null }) =>
      to
        ? api.promoteRankMember(to, membershipId)
        : from
          ? api.demoteRankMember(from, membershipId)
          : Promise.resolve(null),
    onSuccess: () => invalidateCommunity(queryClient)
  });
}
