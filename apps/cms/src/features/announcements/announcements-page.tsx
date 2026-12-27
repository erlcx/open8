import { Link } from "react-router-dom";
import { Megaphone, Pin, PinOff } from "lucide-react";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  PageHeader,
  Stack,
  useToast
} from "@openten8/ui";

import type { AnnouncementAudienceOptions, AnnouncementListItem } from "../../lib/api";
import {
  useAnnouncementAudienceOptions,
  useAnnouncements,
  useUpdateAnnouncement
} from "../../lib/announcements";
import { errorMessage } from "@openten8/api-client";
import { AudienceBadge } from "../../components/audience-badge";
import { formatDate } from "../../lib/format";
import { useCommunityContext } from "../communities/community-layout";
import { AnnouncementCreateDialog } from "./announcement-create-dialog";
import {
  announcementStatusBadge,
  announcementStatusLabel,
  announcementVisibilityLabel
} from "./announcement-meta";

export function AnnouncementsPage() {
  const { community, viewer } = useCommunityContext();
  const query = useAnnouncements();
  // Audience targets are manager-only; a reader sees the generic label.
  const audience = useAnnouncementAudienceOptions({
    enabled: viewer.canManageAnnouncements
  });

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Announcements"
        description="Share news and updates with your community."
        actions={
          viewer.canManageAnnouncements ? <AnnouncementCreateDialog /> : null
        }
      />

      {query.isPending ? (
        <LoadingState label="Loading announcements…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState
          icon={<Megaphone aria-hidden />}
          title={viewer.canManageAnnouncements ? "No announcements yet" : "No announcements shared with you"}
          description={
            viewer.canManageAnnouncements
              ? "News and updates you post will show up here."
              : "Announcements shared with you will show up here."
          }
        />
      ) : (
        <Stack gap="md">
          {query.data.map((announcement) => (
            <AnnouncementCard
              key={announcement.id}
              announcement={announcement}
              canManage={viewer.canManageAnnouncements}
              audience={audience.data}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function AnnouncementCard({
  announcement,
  canManage,
  audience
}: {
  announcement: AnnouncementListItem;
  canManage: boolean;
  audience: AnnouncementAudienceOptions | undefined;
}) {
  const { toast } = useToast();
  const update = useUpdateAnnouncement(announcement.slug);

  function togglePin() {
    update.mutate(
      { pinned: !announcement.pinned },
      {
        onSuccess: () =>
          toast({
            title: announcement.pinned ? "Unpinned announcement" : "Pinned announcement",
            variant: "success"
          }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            to={`/announcements/${announcement.slug}`}
            className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex flex-wrap items-center gap-2">
              {announcement.pinned ? (
                <Pin aria-label="Pinned" className="size-4 shrink-0 text-primary" />
              ) : null}
              <span className="font-semibold text-foreground hover:underline">{announcement.title}</span>
              {announcement.status === "draft" ? (
                <Badge variant={announcementStatusBadge.draft}>{announcementStatusLabel.draft}</Badge>
              ) : null}
            </span>
          </Link>
          {announcement.summary ? (
            <p className="mt-1 text-sm text-muted-foreground">{announcement.summary}</p>
          ) : null}
        </div>

        {canManage ? (
          <IconButton
            label={announcement.pinned ? "Unpin announcement" : "Pin announcement"}
            variant="ghost"
            size="sm"
            className="shrink-0"
            loading={update.isPending}
            onClick={togglePin}
          >
            {announcement.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
          </IconButton>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <AudienceBadge
          target={announcement}
          options={audience}
          fallbackLabel={announcementVisibilityLabel[announcement.visibility]}
        />
        <span>
          {announcement.publishedAt
            ? `Published ${formatDate(announcement.publishedAt)}`
            : "Not published yet"}
        </span>
        {announcement.createdBy ? <span>by {announcement.createdBy.displayName}</span> : null}
      </div>
    </Card>
  );
}
