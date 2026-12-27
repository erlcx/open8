import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";

import { alreadySaved } from "./use-unsaved-changes";

/**
 * Renaming something can change its slug, and with it the page's address. Call the returned
 * function with the saved row before invalidating: a refetch under the old slug would 404.
 */
export function useFollowSlug(path: string, detailKey: (ref: string) => QueryKey) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return (saved: { id: string; slug: string }) => {
    // Read now rather than at render: the page may have been left while the save was running.
    const ref = window.location.pathname.split(`${path}/`)[1];
    if (!ref || ref === saved.slug || ref === saved.id) return;
    const shown = queryClient.getQueryData<{ id: string }>(detailKey(ref));
    if (shown?.id !== saved.id) return;

    queryClient.setQueryData(detailKey(saved.slug), { ...shown, ...saved });
    navigate(
      { pathname: `${path}/${saved.slug}`, search: window.location.search },
      { ...alreadySaved, replace: true, flushSync: true }
    );
  };
}
