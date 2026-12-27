import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type CreateCharacterInput, type UpdateCharacterInput } from "./api";
import { invalidateCommunity } from "./query-keys";

export const characterKeys = {
  all: () => ["community", "characters"] as const,
  list: (params: { membershipId?: string; search?: string }) =>
    [...characterKeys.all(), "list", params] as const,
  detail: (characterId: string) =>
    [...characterKeys.all(), "detail", characterId] as const
};

export function useCharacters(
  params: { membershipId?: string; search?: string } = {},
  options: { enabled?: boolean } = {}
) {
  return useQuery({
    queryKey: characterKeys.list(params),
    queryFn: () => api.listCharacters(params),
    enabled: options.enabled ?? true
  });
}

export function useCharacter(characterId: string) {
  return useQuery({
    queryKey: characterKeys.detail(characterId),
    queryFn: () => api.getCharacter(characterId)
  });
}

export function useCreateCharacter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCharacterInput) => api.createCharacter(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateCharacter(characterId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateCharacterInput) => api.updateCharacter(characterId, input),
    onSuccess: () => invalidateCommunity(queryClient)
  });
}

export function useDeleteCharacter(characterId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.deleteCharacter(characterId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
