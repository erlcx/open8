import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type CorrectHoursInput, type LeaveInput } from "./api";
import { invalidateCommunity } from "./query-keys";

const keys = ["community", "activity"] as const;

export function useMyActivity() {
  return useQuery({ queryKey: [...keys, "own"], queryFn: api.getMyActivity });
}

/** Everyone's hours in the week a day is in, or this week. */
export function useHours(week: string | undefined, options: { enabled: boolean }) {
  return useQuery({
    queryKey: [...keys, "hours", week ?? "now"],
    queryFn: () => api.getHours(week),
    placeholderData: keepPreviousData,
    ...options
  });
}

export function useMemberActivity(membershipId: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: [...keys, "member", membershipId],
    queryFn: () => api.getMemberActivity(membershipId),
    ...options
  });
}

/** What someone's hours are made of, in the week a day is in. */
export function useHoursBreakdown(membershipId: string, day: string) {
  return useQuery({
    queryKey: [...keys, "breakdown", membershipId, day],
    queryFn: () => api.getHoursBreakdown(membershipId, day),
    placeholderData: keepPreviousData
  });
}

export function useLeave(options: { enabled: boolean }) {
  return useQuery({ queryKey: [...keys, "leave"], queryFn: api.getLeave, ...options });
}

function useActivityMutation<Input>(mutationFn: (input: Input) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export const useCorrectHours = (membershipId: string) =>
  useActivityMutation((input: CorrectHoursInput) => api.correctHours(membershipId, input));

/** Without a member it's the reader asking for their own. */
export const useAddLeave = () =>
  useActivityMutation(({ membershipId, ...input }: LeaveInput & { membershipId: string | null }) =>
    api.addLeave(membershipId, input)
  );

export const useAnswerLeave = (leaveId: string, decision: "approve" | "deny") =>
  useActivityMutation((answer: string) => api.answerLeave(leaveId, decision, answer));

export const useCancelLeave = () => useActivityMutation(api.cancelLeave);
