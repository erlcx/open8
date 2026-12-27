import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type CreateDepartmentInput, type UpdateDepartmentInput } from "./api";
import { invalidateCommunity } from "./query-keys";
import { useFollowSlug } from "./use-follow-slug";

const departmentKeys = {
  all: () => ["community", "departments"] as const,
  list: () => [...departmentKeys.all(), "list"] as const,
  detail: (departmentId: string) =>
    [...departmentKeys.all(), "detail", departmentId] as const
};

export function useDepartments(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: departmentKeys.list(),
    queryFn: () => api.listDepartments(),
    enabled: options.enabled ?? true
  });
}

export function useDepartment(departmentId: string) {
  return useQuery({
    queryKey: departmentKeys.detail(departmentId),
    queryFn: () => api.getDepartment(departmentId)
  });
}

export function useCreateDepartment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDepartmentInput) => api.createDepartment(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateDepartment(departmentId: string) {
  const queryClient = useQueryClient();
  const followSlug = useFollowSlug("/departments", departmentKeys.detail);
  return useMutation({
    mutationFn: (input: UpdateDepartmentInput) => api.updateDepartment(departmentId, input),
    onSuccess: (saved) => {
      followSlug(saved);
      return invalidateCommunity(queryClient);
    }
  });
}

export function useArchiveDepartment(departmentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reason?: string) => api.archiveDepartment(departmentId, reason),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useAssignDepartmentMember(departmentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (membershipId: string) =>
      api.assignDepartmentMember(departmentId, membershipId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useRemoveDepartmentMember(departmentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (membershipId: string) =>
      api.removeDepartmentMember(departmentId, membershipId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

/** Set or clear a department member's callsign (validated against the department's format). */
export function useSetDepartmentMemberCallsign(departmentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, callsign }: { membershipId: string; callsign: string | null }) =>
      api.setDepartmentMemberCallsign(departmentId, membershipId, callsign),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

/**
 * Set or change a department member's rank from the department roster. Promotion
 * replaces any existing rank the member holds within the same department.
 */
export function useSetDepartmentMemberRank(departmentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, rankId }: { membershipId: string; rankId: string }) =>
      api.promoteRankMember(rankId, membershipId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

/** Remove a department member's current rank (without removing them from the department). */
export function useClearDepartmentMemberRank(departmentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, rankId }: { membershipId: string; rankId: string }) =>
      api.demoteRankMember(rankId, membershipId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
