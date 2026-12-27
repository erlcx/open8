import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { brandingQueryKey } from "@open8/app-shell";

import {
  api,
  ApiError,
  type CreateCommunityInput,
  type UpdateCommunityInput
} from "./api";
import { communityKeys, invalidateCommunity } from "./query-keys";

/** Neither a 404 nor a 403 becomes reachable by retrying — fail fast instead. */
function retryUnlessDenied(failureCount: number, error: unknown) {
  if (error instanceof ApiError && (error.code === "not_found" || error.code === "forbidden")) {
    return false;
  }
  return failureCount < 3;
}

export function useCommunity() {
  return useQuery({
    queryKey: communityKeys.detail(),
    queryFn: () => api.getCommunity(),
    // A non-member gets a 404 here; don't retry so the public landing shows promptly.
    retry: retryUnlessDenied,
    // The landing's header mounts this query too. Restarting the failed query there
    // would put the layout back into loading, unmount the landing, and loop forever.
    retryOnMount: false
  });
}

/** Backs the landing shown when {@link useCommunity} 404s for someone who isn't a member. */
export function usePublicCommunity() {
  return useQuery({
    queryKey: communityKeys.public(),
    queryFn: () => api.getPublicCommunity(),
    retry: retryUnlessDenied
  });
}

export function useCreateCommunity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCommunityInput) => api.createCommunity(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
      void queryClient.invalidateQueries({ queryKey: brandingQueryKey });
    }
  });
}

export function useUpdateCommunity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateCommunityInput) => api.updateCommunity(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: brandingQueryKey });
      return invalidateCommunity(queryClient);
    }
  });
}

/** Become a member, with a join link's code or because the community is open. */
export function useJoinCommunity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code?: string) => api.joinCommunity(code),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
