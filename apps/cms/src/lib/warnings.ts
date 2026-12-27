import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api";
import { invalidateCommunity } from "./query-keys";

const keys = ["community", "warnings"] as const;

/** Appeals waiting, then every other warning from the newest. */
export function useWarnings(options: { enabled: boolean }) {
  return useInfiniteQuery({
    queryKey: [...keys, "list"],
    queryFn: ({ pageParam }) => api.listWarnings(pageParam),
    initialPageParam: 0,
    getNextPageParam: ({ total }, pages) => {
      const shown = pages.reduce((sum, { warnings }) => sum + warnings.length, 0);
      return shown < total ? shown : undefined;
    },
    placeholderData: keepPreviousData,
    ...options
  });
}

export function useMemberWarnings(membershipId: string, options: { enabled: boolean }) {
  return useQuery({
    queryKey: [...keys, "member", membershipId],
    queryFn: () => api.getMemberWarnings(membershipId),
    ...options
  });
}

/** Who the viewer may warn, and what about. */
export function useWarnablePeople(options: { enabled: boolean }) {
  return useQuery({ queryKey: [...keys, "people"], queryFn: api.listWarnablePeople, ...options });
}

export function useOwnWarnings() {
  return useQuery({ queryKey: [...keys, "own"], queryFn: api.listOwnWarnings });
}

function useWarningMutation<Input>(mutationFn: (input: Input) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export const useGiveWarning = () => useWarningMutation(api.giveWarning);

export const useWithdrawWarning = (id: string) =>
  useWarningMutation((reason: string) => api.withdrawWarning(id, reason));

export const useAppealWarning = (id: string) =>
  useWarningMutation((appeal: string) => api.appealWarning(id, appeal));

export const useAnswerAppeal = (id: string, decision: "accept" | "deny") =>
  useWarningMutation((answer: string) => api.answerAppeal(id, decision, answer));
