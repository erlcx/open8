import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type CreateDocumentInput, type UpdateDocumentInput } from "./api";
import { invalidateAfterDelete, invalidateCommunity } from "./query-keys";
import { useFollowSlug } from "./use-follow-slug";

/** Query keys for documents, all nested under the community scope. */
export const documentKeys = {
  all: () => ["community", "documents"] as const,
  list: () => [...documentKeys.all(), "list"] as const,
  detail: (documentRef: string) =>
    [...documentKeys.all(), "detail", documentRef] as const,
  versions: (documentRef: string) =>
    [...documentKeys.all(), "versions", documentRef] as const
};

export function useDocuments() {
  return useQuery({
    queryKey: documentKeys.list(),
    queryFn: () => api.listDocuments()
  });
}

export function useDocument(documentRef: string) {
  return useQuery({
    queryKey: documentKeys.detail(documentRef),
    queryFn: () => api.getDocument(documentRef),
    enabled: Boolean(documentRef)
  });
}

export function useDocumentVersions(documentRef: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: documentKeys.versions(documentRef),
    queryFn: () => api.listDocumentVersions(documentRef),
    enabled: (options.enabled ?? true) && Boolean(documentRef)
  });
}

/** Targeting options (departments + ranks) for the editor; managers only. */
export function useDocumentAudienceOptions(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: [...documentKeys.all(), "audience-options"] as const,
    queryFn: () => api.getDocumentAudienceOptions(),
    enabled: options.enabled ?? true
  });
}

export function useCreateDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDocumentInput) => api.createDocument(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateDocument(documentRef: string) {
  const queryClient = useQueryClient();
  const followSlug = useFollowSlug("/documents", documentKeys.detail);
  return useMutation({
    mutationFn: (input: UpdateDocumentInput) => api.updateDocument(documentRef, input),
    onSuccess: (saved) => {
      followSlug(saved);
      return invalidateCommunity(queryClient);
    }
  });
}

export function useDeleteDocument(documentRef: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.deleteDocument(documentRef),
    onSuccess: () => {
      invalidateAfterDelete(queryClient, documentKeys.detail(documentRef), documentKeys.versions(documentRef));
    }
  });
}

export function useRestoreDocumentVersion(documentRef: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (version: number) => api.restoreDocumentVersion(documentRef, version),
    onSuccess: () => invalidateCommunity(queryClient)
  });
}
