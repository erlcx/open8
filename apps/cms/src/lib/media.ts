import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ImageScope } from "@openten8/types";

import { api } from "./api";
import { invalidateCommunity } from "./query-keys";

type MediaLibraryQuery = { scope?: ImageScope; q?: string; page?: number };

/** Query keys for the media library, nested under the community scope. */
export const mediaKeys = {
  all: () => ["community", "media"] as const,
  list: (query: MediaLibraryQuery) => [...mediaKeys.all(), "list", query] as const
};

export function useMediaLibrary(query: MediaLibraryQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: mediaKeys.list(query),
    queryFn: () => api.getMediaLibrary(query),
    enabled: options.enabled ?? true,
    placeholderData: keepPreviousData
  });
}

export function useUpdateScopedImage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { imageId: string; label?: string | null; scope?: ImageScope }) =>
      api.updateScopedImage(input.imageId, { label: input.label, scope: input.scope }),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useArchiveScopedImage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (imageId: string) => api.archiveScopedImage(imageId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
