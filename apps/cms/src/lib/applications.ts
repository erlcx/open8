import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ApplicationResponseStatus } from "@open8/types";

import {
  api,
  type AcceptApplicationInput,
  type ApplicationStatusInput,
  type CreateApplicationFormInput,
  type DenyApplicationInput,
  type UpdateApplicationFormInput
} from "./api";
import { invalidateAfterDelete, invalidateCommunity } from "./query-keys";
import { useFollowSlug } from "./use-follow-slug";

/**
 * Query keys for the application system. Everything lives under the community
 * scope so a community-wide invalidation (e.g. after an acceptance that creates
 * a member) refreshes forms, responses, and the applicant surface together.
 */
export const applicationKeys = {
  all: () => ["community", "applications"] as const,
  forms: () => [...applicationKeys.all(), "forms"] as const,
  form: (formRef: string) =>
    [...applicationKeys.all(), "form", formRef] as const,
  responses: (params: { formId?: string; status?: string; applicantId?: string }) =>
    [...applicationKeys.all(), "responses", params] as const,
  response: (responseId: string) =>
    [...applicationKeys.all(), "response", responseId] as const,
  apply: () => [...applicationKeys.all(), "apply"] as const,
  applyForm: (formRef: string) =>
    [...applicationKeys.all(), "apply", formRef] as const,
  mine: () => [...applicationKeys.all(), "mine"] as const
};

// --- forms (staff) ---------------------------------------------------------

export function useApplicationForms(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: applicationKeys.forms(),
    queryFn: () => api.listApplicationForms(),
    enabled: options.enabled ?? true
  });
}

export function useApplicationForm(formRef: string) {
  return useQuery({
    queryKey: applicationKeys.form(formRef),
    queryFn: () => api.getApplicationForm(formRef),
    enabled: Boolean(formRef)
  });
}

export function useCreateApplicationForm() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateApplicationFormInput) => api.createApplicationForm(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateApplicationForm(formRef: string) {
  const queryClient = useQueryClient();
  const followSlug = useFollowSlug("/applications", applicationKeys.form);
  return useMutation({
    mutationFn: (input: UpdateApplicationFormInput) =>
      api.updateApplicationForm(formRef, input),
    onSuccess: (saved) => {
      followSlug(saved);
      return invalidateCommunity(queryClient);
    }
  });
}

export function useDeleteApplicationForm(formRef: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.deleteApplicationForm(formRef),
    onSuccess: () => {
      invalidateAfterDelete(queryClient, applicationKeys.form(formRef));
    }
  });
}

// --- responses (staff review) ---------------------------------------------

export function useApplicationResponses(
  params: { formId?: string; status?: ApplicationResponseStatus; applicantId?: string } = {},
  options: { enabled?: boolean } = {}
) {
  return useQuery({
    queryKey: applicationKeys.responses(params),
    queryFn: () => api.listApplicationResponses(params),
    enabled: options.enabled ?? true
  });
}

export function useApplicationResponse(responseId: string) {
  return useQuery({
    queryKey: applicationKeys.response(responseId),
    queryFn: () => api.getApplicationResponse(responseId),
    enabled: Boolean(responseId)
  });
}

export function useAddApplicationNote(responseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => api.addApplicationNote(responseId, body),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useSetApplicationStatus(responseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ApplicationStatusInput) => api.setApplicationStatus(responseId, input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useAcceptApplication(responseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AcceptApplicationInput) =>
      api.acceptApplication(responseId, input),
    onSuccess: () => {
      // Acceptance creates/activates a membership and may assign a department and
      // rank, so refresh the whole community scope, not just the applications.
      invalidateCommunity(queryClient);
    }
  });
}

export function useDenyApplication(responseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DenyApplicationInput) => api.denyApplication(responseId, input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

// --- applicant surface -----------------------------------------------------

export function useApplyForms() {
  return useQuery({
    queryKey: applicationKeys.apply(),
    queryFn: () => api.getApplyForms()
  });
}

export function useApplyForm(formRef: string) {
  return useQuery({
    queryKey: applicationKeys.applyForm(formRef),
    queryFn: () => api.getApplyForm(formRef),
    enabled: Boolean(formRef)
  });
}

export function useSubmitApplication(formRef: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      api.submitApplication(formRef, values),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useMyApplications() {
  return useQuery({
    queryKey: applicationKeys.mine(),
    queryFn: () => api.getMyApplications()
  });
}

export function useWithdrawApplication() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (responseId: string) => api.withdrawApplication(responseId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
