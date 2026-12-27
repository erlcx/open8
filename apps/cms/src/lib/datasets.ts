import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type CreateDatasetInput, type UpdateDatasetInput } from "./api";
import { invalidateAfterDelete, invalidateCommunity } from "./query-keys";
import { useFollowSlug } from "./use-follow-slug";

export const datasetKeys = {
  all: () => ["community", "datasets"] as const,
  list: () => [...datasetKeys.all(), "list"] as const,
  detail: (datasetRef: string) => [...datasetKeys.all(), "detail", datasetRef] as const
};

export function useDatasets() {
  return useQuery({
    queryKey: datasetKeys.list(),
    queryFn: () => api.listDatasets()
  });
}

export function useDataset(datasetRef: string) {
  return useQuery({
    queryKey: datasetKeys.detail(datasetRef),
    queryFn: () => api.getDataset(datasetRef)
  });
}

export function useCreateDataset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDatasetInput) => api.createDataset(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateDataset(datasetRef: string) {
  const queryClient = useQueryClient();
  const followSlug = useFollowSlug("/settings/lists", datasetKeys.detail);
  return useMutation({
    mutationFn: (input: UpdateDatasetInput) => api.updateDataset(datasetRef, input),
    onSuccess: (saved) => {
      followSlug(saved);
      return invalidateCommunity(queryClient);
    }
  });
}

export function useDeleteDataset(datasetRef: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.deleteDataset(datasetRef),
    onSuccess: () => {
      invalidateAfterDelete(queryClient, datasetKeys.detail(datasetRef));
    }
  });
}

export function useCreateDatasetEntry(datasetRef: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: Record<string, unknown>) => api.createDatasetEntry(datasetRef, values),
    onSuccess: () => {
      // Detail holds the entries; the list shows entry counts.
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateDatasetEntry(datasetRef: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ entryId, values }: { entryId: string; values: Record<string, unknown> }) =>
      api.updateDatasetEntry(datasetRef, entryId, values),
    onSuccess: () => invalidateCommunity(queryClient)
  });
}

export function useDeleteDatasetEntry(datasetRef: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entryId: string) => api.deleteDatasetEntry(datasetRef, entryId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
