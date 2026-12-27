import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { api, type AnnouncementRow, type CreateAnnouncementInput, type UpdateAnnouncementInput } from "./api";
import { invalidateAfterDelete, invalidateCommunity } from "./query-keys";
import { useFollowSlug } from "./use-follow-slug";

/** Query keys for announcements, all nested under the community scope. */
export const announcementKeys = {
  all: () => ["community", "announcements"] as const,
  list: () => [...announcementKeys.all(), "list"] as const,
  detail: (announcementRef: string) =>
    [...announcementKeys.all(), "detail", announcementRef] as const
};

export function useAnnouncements() {
  return useQuery({
    queryKey: announcementKeys.list(),
    queryFn: () => api.listAnnouncements()
  });
}

export function useAnnouncement(announcementRef: string) {
  return useQuery({
    queryKey: announcementKeys.detail(announcementRef),
    queryFn: () => api.getAnnouncement(announcementRef),
    enabled: Boolean(announcementRef)
  });
}

/** Targeting options (departments + ranks) for the editor; managers only. */
export function useAnnouncementAudienceOptions(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: [...announcementKeys.all(), "audience-options"] as const,
    queryFn: () => api.getAnnouncementAudienceOptions(),
    enabled: options.enabled ?? true
  });
}

export function useCreateAnnouncement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateAnnouncementInput) => api.createAnnouncement(input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateAnnouncement(announcementRef: string) {
  const queryClient = useQueryClient();
  const followSlug = useFollowSlug("/announcements", announcementKeys.detail);
  return useMutation({
    mutationFn: (input: UpdateAnnouncementInput) =>
      api.updateAnnouncement(announcementRef, input),
    onSuccess: (saved) => {
      followSlug(saved);
      return invalidateCommunity(queryClient);
    }
  });
}

/** Pins an announcement to the top of the list, or lets it go. */
export function useTogglePin({ slug, pinned }: AnnouncementRow) {
  const { toast } = useToast();
  const update = useUpdateAnnouncement(slug);
  return () =>
    update.mutate(
      { pinned: !pinned },
      {
        onSuccess: () => toast({ title: pinned ? "Unpinned" : "Pinned to the top", variant: "success" }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
}

export function useDeleteAnnouncement(announcementRef: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.deleteAnnouncement(announcementRef),
    onSuccess: () => {
      invalidateAfterDelete(queryClient, announcementKeys.detail(announcementRef));
    }
  });
}
