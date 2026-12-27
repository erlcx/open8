import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  api,
  type CreateLicenseTypeInput,
  type IssueLicenseInput,
  type UpdateLicenseInput,
  type UpdateLicenseTypeInput
} from "./api";
import { invalidateAfterDelete, invalidateCommunity } from "./query-keys";
import { useFollowSlug } from "./use-follow-slug";

// --- license types (owner-defined: Driver, CCW, …) -------------------------

export const licenseTypeKeys = {
  all: () => ["community", "license-types"] as const,
  list: () => [...licenseTypeKeys.all(), "list"] as const,
  detail: (typeRef: string) =>
    [...licenseTypeKeys.all(), "detail", typeRef] as const
};

export function useLicenseTypes(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: licenseTypeKeys.list(),
    queryFn: () => api.listLicenseTypes(),
    enabled: options.enabled ?? true
  });
}

export function useLicenseType(typeRef: string) {
  return useQuery({
    queryKey: licenseTypeKeys.detail(typeRef),
    queryFn: () => api.getLicenseType(typeRef),
    enabled: Boolean(typeRef)
  });
}

export function useCreateLicenseType() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateLicenseTypeInput) => api.createLicenseType(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateLicenseType(typeRef: string) {
  const queryClient = useQueryClient();
  const followSlug = useFollowSlug("/settings/licenses", licenseTypeKeys.detail);
  return useMutation({
    mutationFn: (input: UpdateLicenseTypeInput) => api.updateLicenseType(typeRef, input),
    onSuccess: (saved) => {
      followSlug(saved);
      return invalidateCommunity(queryClient);
    }
  });
}

export function useDeleteLicenseType(typeRef: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.deleteLicenseType(typeRef),
    onSuccess: () => {
      invalidateAfterDelete(queryClient, licenseTypeKeys.detail(typeRef));
    }
  });
}

// --- license instances (issued to / held by a character) -------------------

export const licenseKeys = {
  all: () => ["community", "licenses"] as const,
  list: (characterId: string) =>
    [...licenseKeys.all(), "list", characterId] as const
};

/** Licenses held by one character (the character profile's Licenses tab). */
export function useLicenses(characterId: string) {
  return useQuery({
    queryKey: licenseKeys.list(characterId),
    queryFn: () => api.listLicenses({ characterId }),
    enabled: Boolean(characterId)
  });
}

export function useIssueLicense() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: IssueLicenseInput) => api.issueLicense(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateLicense(licenseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateLicenseInput) => api.updateLicense(licenseId, input),
    onSuccess: () => invalidateCommunity(queryClient)
  });
}

export function useRevokeLicense(licenseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reason?: string) => api.revokeLicense(licenseId, reason),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
