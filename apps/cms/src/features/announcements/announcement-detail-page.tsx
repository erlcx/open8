import { useParams } from "react-router-dom";
import { DropdownMenuItem, LoadingState } from "@open8/ui";

import type { AnnouncementDetail } from "../../lib/api";
import {
  useAnnouncement,
  useAnnouncementAudienceOptions,
  useDeleteAnnouncement,
  useTogglePin,
  useUpdateAnnouncement
} from "../../lib/announcements";
import { PostError, PostPage } from "../../components/post-page";
import { formatDate } from "../../lib/format";
import { usePageTitle } from "../../lib/use-page-title";

export function AnnouncementDetailPage() {
  const { announcementRef = "" } = useParams<{ announcementRef: string }>();
  const query = useAnnouncement(announcementRef);
  usePageTitle(query.data?.title);

  if (query.isPending) return <LoadingState label="Loading announcement…" />;
  if (query.isError) {
    return <PostError query={query} noun="announcement" listPath="/announcements" listLabel="Announcements" />;
  }
  return <Announcement announcementRef={announcementRef} announcement={query.data} />;
}

function Announcement({
  announcementRef,
  announcement
}: {
  announcementRef: string;
  announcement: AnnouncementDetail;
}) {
  const update = useUpdateAnnouncement(announcementRef);
  const remove = useDeleteAnnouncement(announcementRef);
  const audienceOptions = useAnnouncementAudienceOptions({ enabled: announcement.canManage });
  const togglePin = useTogglePin(announcement);

  return (
    <PostPage
      post={announcement}
      noun="announcement"
      listPath="/announcements"
      listLabel="Announcements"
      update={update}
      remove={remove}
      audienceOptions={audienceOptions}
      byline={
        <>
          {announcement.publishedAt ? formatDate(announcement.publishedAt) : "Not published yet"}
          {announcement.createdBy ? `, by ${announcement.createdBy.displayName}` : null}
        </>
      }
      placeholder="The server will be down Saturday from 2 to 4 pm ET."
      summaryHint="Posted in Discord instead of the start of the text."
      deleteConsequence="It disappears from the list, for good."
      menuItems={
        <DropdownMenuItem onSelect={togglePin}>
          {announcement.pinned ? "Unpin" : "Pin to the top"}
        </DropdownMenuItem>
      }
    />
  );
}
