import { Link } from "react-router-dom";
import { Pin, PinOff } from "lucide-react";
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
} from "@open8/ui";

import type { AnnouncementAudienceOptions, AnnouncementListItem } from "../../lib/api";
import {
  useAnnouncementAudienceOptions,
  useAnnouncements,
  useUpdateAnnouncement
} from "../../lib/announcements";
import { errorMessage } from "@open8/api-client";
import { Audience } from "../../components/audience";
import { formatDate } from "../../lib/format";
import { useCommunityContext } from "../communities/community-layout";
import { AnnouncementCreateDialog } from "./announcement-create-dialog";

export function AnnouncementsPage() {
  const { viewer } = useCommunityContext();
  const query = useAnnouncements();
  const audience = useAnnouncementAudienceOptions({
    enabled: viewer.canManageAnnouncements
  });

  return (
    <Stack gap="lg">
      <PageHeader
        title="Announcements"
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
          title="No announcements yet"
        />
      ) : (
        <Stack gap="md" className="max-w-3xl">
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
            title: announcement.pinned ? "Announcement unpinned" : "Announcement pinned",
            variant: "success"
          }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  return (
    <Card className="flex items-start gap-4 p-5">
      <div className="min-w-0 flex-1">
        <h2 className="text-[17px] font-semibold leading-6">
          <Link
            to={`/announcements/${announcement.slug}`}
            className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {announcement.title}
          </Link>
        </h2>
        {announcement.summary ? <p className="mt-1 text-base">{announcement.summary}</p> : null}
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
          {announcement.publishedAt ? formatDate(announcement.publishedAt) : <Badge>Draft</Badge>}
          {announcement.createdBy ? <span>{announcement.createdBy.displayName}</span> : null}
          {canManage ? <Audience target={announcement} options={audience} /> : null}
          {announcement.pinned ? (
            <span className="inline-flex items-center gap-1">
              <Pin aria-hidden className="size-3.5" />
              Pinned
            </span>
          ) : null}
        </p>
      </div>

      {canManage ? (
        <IconButton
          label={`${announcement.pinned ? "Unpin" : "Pin"} ${announcement.title}`}
          variant="ghost"
          size="sm"
          className="-mr-1 -mt-1 shrink-0"
          loading={update.isPending}
          onClick={togglePin}
        >
          {announcement.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
        </IconButton>
      ) : null}
    </Card>
  );
}
