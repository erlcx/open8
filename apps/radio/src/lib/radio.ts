import { useQuery } from "@tanstack/react-query";

import { api } from "./api";

/**
 * Query keys. Everything sits under `scope`, so channel-tree mutations refresh the
 * tree and every department and rank list with one invalidation.
 */
export const radioKeys = {
  scope: ["community"] as const,
  detail: ["community", "detail"] as const,
  tree: () => ["community", "radio", "tree"] as const,
  departments: () => ["community", "departments"] as const,
  ranks: () => ["community", "ranks"] as const
};

/** The community's name and logo, and which products this member can open. */
export function useCommunity() {
  return useQuery({
    queryKey: radioKeys.detail,
    queryFn: () => api.getCommunity(),
    refetchOnWindowFocus: true,
    refetchOnReconnect: true
  });
}

export function useRadioTree() {
  return useQuery({
    queryKey: radioKeys.tree(),
    queryFn: () => api.getTree(),
    refetchOnWindowFocus: true,
    refetchOnReconnect: true
  });
}
