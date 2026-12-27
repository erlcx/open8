import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api";
import { invalidateCommunity } from "./query-keys";

const integrationKeys = {
  list: () => ["community", "integrations"] as const
};

export function useGameConnections(options: { enabled?: boolean; refetchInterval?: number } = {}) {
  return useQuery({
    queryKey: integrationKeys.list(),
    queryFn: () => api.listGameConnections(),
    enabled: options.enabled ?? true,
    refetchInterval: options.refetchInterval
  });
}

export function useConnectGameServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (serverKey: string) => api.connectGameServer(serverKey),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useRotateGameServerKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { connectionId: string; serverKey: string }) =>
      api.rotateGameServerKey(input.connectionId, input.serverKey),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useTestGameConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (connectionId: string) => api.testGameConnection(connectionId),
    // A test updates the stored status/lastError server-side on failure.
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useDisconnectGameServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (connectionId: string) => api.disconnectGameServer(connectionId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
