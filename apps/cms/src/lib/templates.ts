import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api";
import { invalidateCommunity } from "./query-keys";

export const templateKeys = {
  all: () => ["community", "templates"] as const
};

/** The curated starter-template catalog for a community. */
export function useTemplates(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: templateKeys.all(),
    queryFn: () => api.listTemplates(),
    enabled: options.enabled ?? true
  });
}

/**
 * Apply a starter template. It can seed a record schema, a license type, or a
 * dataset, so it refreshes the whole community scope rather than guessing.
 */
export function useApplyTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (templateKey: string) => api.applyTemplate(templateKey),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
