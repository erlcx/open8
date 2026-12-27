import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { errorMessage } from "@open8/api-client";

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

export function useRemoveDepartmentMember(departmentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (membershipId: string) => api.removeDepartmentMember(departmentId, membershipId),
    onSuccess: () => invalidateCommunity(queryClient)
  });
}

/** Set or clear a department member's callsign (validated against the department's format). */
export function useSetDepartmentMemberCallsign(departmentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ membershipId, callsign }: { membershipId: string; callsign: string | null }) =>
      api.setDepartmentMemberCallsign(departmentId, membershipId, callsign),
    onSuccess: () => invalidateCommunity(queryClient)
  });
}

export interface PlacedPerson {
  id: string;
  name: string;
  /** Whether they're in the department already, and at what rank. */
  assigned: boolean;
  rankId: string | null;
}

/**
 * Put people in a department at a rank. One after the other, so somebody who can't be placed
 * doesn't stop the rest: who and why comes back.
 */
export function usePlaceMembers() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      people,
      departmentId,
      rankId
    }: {
      people: PlacedPerson[];
      departmentId: string;
      rankId: string | null;
    }) => {
      const problems: { person: PlacedPerson; message: string }[] = [];
      for (const person of people) {
        try {
          if (!person.assigned) await api.assignDepartmentMember(departmentId, person.id);
          if (rankId && rankId !== person.rankId) await api.promoteRankMember(rankId, person.id);
        } catch (error) {
          problems.push({ person, message: errorMessage(error) });
        }
      }
      return problems;
    },
    onSettled: () => invalidateCommunity(queryClient)
  });
}
