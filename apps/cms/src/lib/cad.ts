import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type CadSettingsResponse, type CadSettingsUpdate } from "./api";
import { invalidateCommunity } from "./query-keys";

const cadKeys = {
  settings: () => ["community", "cad-settings"] as const
};

export function useCadSettings(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: cadKeys.settings(),
    queryFn: () => api.getCadSettings(),
    enabled: options.enabled ?? true
  });
}

/**
 * The switches move at once, before the server answers. Everything else on the page is a draft
 * that has to stay unsaved until it really is saved, so only the switches are optimistic.
 */
export function useUpdateCadSettings() {
  const queryClient = useQueryClient();
  const key = cadKeys.settings();

  return useMutation({
    mutationFn: (update: CadSettingsUpdate) => api.updateCadSettings(update),
    onMutate: async ({ modules, fireEms }: CadSettingsUpdate) => {
      if (!modules && !fireEms) return {};
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<CadSettingsResponse>(key);
      if (previous) {
        queryClient.setQueryData<CadSettingsResponse>(key, {
          ...previous,
          settings: {
            ...previous.settings,
            modules: { ...previous.settings.modules, ...modules },
            fireEms: fireEms ?? previous.settings.fireEms
          }
        });
      }
      return { previous };
    },
    onError: (_error, _update, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
    },
    onSuccess: (settings) => {
      queryClient.setQueryData<CadSettingsResponse>(key, (current) => current && { ...current, settings });
    },
    // After a failure too: the part that did get saved then counts as saved.
    onSettled: () => {
      invalidateCommunity(queryClient);
    }
  });
}
