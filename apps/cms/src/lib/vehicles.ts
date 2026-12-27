import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type CreateVehicleInput, type UpdateVehicleInput } from "./api";
import { invalidateCommunity } from "./query-keys";

export const vehicleKeys = {
  all: () => ["community", "vehicles"] as const,
  list: (characterId: string) => [...vehicleKeys.all(), "list", characterId] as const
};

/** Vehicles owned by one character (the character profile's Vehicles tab). */
export function useVehicles(characterId: string) {
  return useQuery({
    queryKey: vehicleKeys.list(characterId),
    queryFn: () => api.listVehicles({ characterId }),
    enabled: Boolean(characterId)
  });
}

export function useCreateVehicle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateVehicleInput) => api.createVehicle(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateVehicle(vehicleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateVehicleInput) => api.updateVehicle(vehicleId, input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useDeleteVehicle(vehicleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.deleteVehicle(vehicleId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
