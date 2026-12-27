import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type CreateRankInput, type Rank, type RankOrderItem, type UpdateRankInput } from "./api";
import { invalidateCommunity } from "./query-keys";

const rankKeys = {
  all: () => ["community", "ranks"] as const,
  list: (departmentId?: string) =>
    [...rankKeys.all(), "list", departmentId ?? "all"] as const,
  detail: (rankId: string) =>
    [...rankKeys.all(), "detail", rankId] as const
};

export function useRanks(departmentId?: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: rankKeys.list(departmentId),
    queryFn: () => api.listRanks(departmentId),
    enabled: options.enabled ?? true
  });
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
        if (!Array.isArray(data)) continue;
        queryClient.setQueryData(
          key,
          (data as Rank[]).map((rank) =>
            positions.has(rank.id) ? { ...rank, position: positions.get(rank.id) as number } : rank
          )
        );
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
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function usePromoteRankMember(rankId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (membershipId: string) => api.promoteRankMember(rankId, membershipId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useDemoteRankMember(rankId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (membershipId: string) => api.demoteRankMember(rankId, membershipId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
