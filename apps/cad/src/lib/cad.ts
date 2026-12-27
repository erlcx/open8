import { useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api";
import { cadKeys as boardKeys } from "./query";

const cadKeys = {
  community: ["cad", "community"] as const,
  access: () => ["cad", "access"] as const,
  bootstrap: () => ["cad", "bootstrap"] as const
};

/** The community's name and logo, and which products this member can open. */
export function useCommunity() {
  return useQuery({
    queryKey: cadKeys.community,
    queryFn: () => api.getCommunity(),
    refetchOnWindowFocus: true,
    refetchOnReconnect: true
  });
}

export function useCadAccess() {
  return useQuery({
    queryKey: cadKeys.access(),
    queryFn: () => api.getCadAccess(),
    refetchOnWindowFocus: true,
    refetchOnReconnect: true
  });
}

export function useCadBootstrap() {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: cadKeys.bootstrap(),
    queryFn: async () => {
      const bootstrap = await api.getCadBootstrap();
      if (bootstrap.dispatch) {
        queryClient.setQueryData(boardKeys.units(), bootstrap.dispatch.units);
        queryClient.setQueryData(boardKeys.openCalls(), bootstrap.dispatch.calls);
        queryClient.setQueryData(boardKeys.panics(), bootstrap.dispatch.panics);
      }
      return bootstrap;
    },
    refetchOnWindowFocus: true,
    refetchOnReconnect: true
  });
}
