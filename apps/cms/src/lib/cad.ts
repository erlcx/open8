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
 * Optimistic: the module switches are driven straight off this query, so without
 * it every toggle snapped back to its old position for the length of the round
 * trip — and because one mutation backs all of them, flipping one switch also
 * greyed out every other switch on the page.
 */
export function useUpdateCadSettings() {
  const queryClient = useQueryClient();
  const key = cadKeys.settings();

  return useMutation({
    mutationFn: (update: CadSettingsUpdate) => api.updateCadSettings(update),
    onMutate: async (update: CadSettingsUpdate) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<CadSettingsResponse>(key);
      if (previous) {
        queryClient.setQueryData<CadSettingsResponse>(key, {
          ...previous,
          settings: {
            ...previous.settings,
            modules: { ...previous.settings.modules, ...update.modules },
            map: update.map ?? previous.settings.map,
            fireEms: update.fireEms ?? previous.settings.fireEms,
            history: update.history ?? previous.settings.history
          }
        });
      }
      return { previous };
    },
    onError: (_error, _update, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
    },
    onSettled: () => {
      invalidateCommunity(queryClient);
    }
  });
}
