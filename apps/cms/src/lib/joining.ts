import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api";
import { invalidateCommunity } from "./query-keys";

export function usePendingMembers(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ["community", "pending-members"],
    queryFn: () => api.listPendingMembers(),
    enabled: options.enabled ?? true
  });
}

export function useJoinLinks() {
  return useQuery({ queryKey: ["community", "join-links"], queryFn: () => api.listJoinLinks() });
}

/** What a join link leads to. Not under `community`: the person opening it isn't in it yet. */
export function useJoinLinkPreview(code: string) {
  return useQuery({
    queryKey: ["join-link", code],
    queryFn: () => api.getJoinLink(code),
    retry: false
  });
}

function useCommunityMutation<Input, Result>(mutationFn: (input: Input) => Promise<Result>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => invalidateCommunity(queryClient) });
}

export const useAddMembers = () => useCommunityMutation(api.addMembers);
export const useCancelPendingMember = () => useCommunityMutation(api.cancelPendingMember);
export const useCreateJoinLink = () => useCommunityMutation(api.createJoinLink);
export const useRevokeJoinLink = () => useCommunityMutation(api.revokeJoinLink);

/** The address people open to join with a link. */
export const joinUrl = (code: string) => `${window.location.origin}/cms/join/${code}`;
