import { useQuery } from "@tanstack/react-query";

import { api } from "../../lib/api";

/** Every connection this person may see, checked live, so it can take a few seconds. */
export function useStatus(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ["community", "status"],
    queryFn: () => api.getStatus(),
    enabled: options.enabled ?? true
  });
}
