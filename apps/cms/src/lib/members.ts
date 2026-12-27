import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MemberStatus } from "@openten8/types";

import { api, type InviteMemberInput, type MemberStatusAction } from "./api";
import { invalidateCommunity } from "./query-keys";

const memberKeys = {
  all: () => ["community", "members"] as const,
  list: (filters: { status?: MemberStatus; search?: string }) =>
    [...memberKeys.all(), "list", filters] as const,
  detail: (membershipId: string) => [...memberKeys.all(), "detail", membershipId] as const,
  history: (membershipId: string) => [...memberKeys.all(), "history", membershipId] as const
};

export function useMembers(
  filters: { status?: MemberStatus; search?: string },
  options: { enabled?: boolean } = {}
) {
  return useQuery({
    queryKey: memberKeys.list(filters),
    queryFn: () => api.listMembers(filters),
    enabled: options.enabled ?? true
  });
}

export function useMember(membershipId: string) {
  return useQuery({
    queryKey: memberKeys.detail(membershipId),
    queryFn: () => api.getMember(membershipId)
  });
}

export function useMemberHistory(membershipId: string) {
  return useQuery({
    queryKey: memberKeys.history(membershipId),
    queryFn: () => api.getMemberHistory(membershipId)
  });
}

export function useInviteMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: InviteMemberInput) => api.inviteMember(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useChangeMemberStatus(membershipId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ action, reason }: { action: MemberStatusAction; reason?: string }) =>
      api.changeMemberStatus(membershipId, action, reason),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateMemberNotes(membershipId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ notes, reason }: { notes: string | null; reason?: string }) =>
      api.updateMemberNotes(membershipId, notes, reason),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

/**
 * Member-scoped department and rank assignment hooks. These let staff edit a
 * member's department/rank assignments directly from the member profile, where
 * the department to act on varies per call rather than being fixed by route.
 */

export function useAssignMemberDepartment(membershipId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (departmentId: string) => api.assignDepartmentMember(departmentId, membershipId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useRemoveMemberDepartment(membershipId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (departmentId: string) => api.removeDepartmentMember(departmentId, membershipId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useSetMemberRank(membershipId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (rankId: string) => api.promoteRankMember(rankId, membershipId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useClearMemberRank(membershipId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (rankId: string) => api.demoteRankMember(rankId, membershipId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
