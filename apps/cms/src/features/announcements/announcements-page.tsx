import { useState } from "react";
import { Link } from "react-router-dom";
import { MoreHorizontal, Pin } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  PageHeader,
  Stack
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { AnnouncementAudienceOptions, AnnouncementListItem } from "../../lib/api";
import {
  useAnnouncementAudienceOptions,
  useAnnouncements,
  useCreateAnnouncement,
  useTogglePin
} from "../../lib/announcements";
import { Audience } from "../../components/audience";
import { Markdown, withoutTitle } from "../../components/markdown";
import { NewPostDialog } from "../../components/new-post-dialog";
import { formatDate } from "../../lib/format";
import { useCommunityContext } from "../communities/community-layout";

export function AnnouncementsPage() {
  const { canManageAnnouncements } = useCommunityContext().viewer;
  const query = useAnnouncements();
  const audience = useAnnouncementAudienceOptions({ enabled: canManageAnnouncements });
  const create = useCreateAnnouncement();

  return (
    <Stack gap="lg" className="max-w-3xl">
      <PageHeader
        title="Announcements"
        actions={
          canManageAnnouncements ? (
            <NewPostDialog
              noun="announcement"
              listPath="/announcements"
              placeholder="Server maintenance this weekend"
              create={create}
            />
          ) : null
        }
      />

      {query.isPending ? (
        <LoadingState label="Loading announcements…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState title="No announcements yet" />
      ) : (
        <Stack gap="md">
          {query.data.map((announcement) => (
            <Announcement
              key={announcement.id}
              announcement={announcement}
              canManage={canManageAnnouncements}
              audience={audience.data}
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function Announcement({
  announcement,
  canManage,
  audience
}: {
  announcement: AnnouncementListItem;
  canManage: boolean;
  audience: AnnouncementAudienceOptions | undefined;
}) {
  const { slug, title, body, summary, publishedAt, status, createdBy, pinned } = announcement;
  const togglePin = useTogglePin(announcement);
  const [open, setOpen] = useState(false);
  const [start, rest] = split(withoutTitle(body, title).trim() || summary || "");

  return (
    <Card className="p-5">
      <article>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-lg font-bold leading-6">
              <Link
                to={`/announcements/${slug}`}
                className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {title}
              </Link>
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              {status === "draft" ? <Badge>Draft</Badge> : <span>{formatDate(publishedAt)}</span>}
              {createdBy ? <span>{createdBy.displayName}</span> : null}
              {canManage && announcement.visibility !== "members" ? (
                <Audience target={announcement} options={audience} />
              ) : null}
              {pinned ? (
                <span className="inline-flex items-center gap-1">
                  <Pin aria-hidden className="size-3.5" />
                  Pinned
                </span>
              ) : null}
            </p>
          </div>
          {canManage ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton size="sm" className="-mr-1 -mt-1" label={`Actions for ${title}`}>
                  <MoreHorizontal aria-hidden />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <Link to={`/announcements/${slug}?tab=edit`}>Edit</Link>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={togglePin}>{pinned ? "Unpin" : "Pin to the top"}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>

        {start ? <Markdown className="mt-4 max-w-[52ch]">{open ? start + rest : start}</Markdown> : null}
        {rest ? (
          <Button
            variant="outline"
            size="sm"
            className="mt-4"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Show less" : "Read the rest"}
          </Button>
        ) : null}
      </article>
    </Card>
  );
}

/** Enough to read most announcements whole. */
const SHOWN = 900;

/** Cuts a long text after the paragraph that fills the space, not in the middle of one. */
function split(text: string): [string, string] {
  if (text.length <= SHOWN * 1.3) return [text, ""];
  const cut = text.indexOf("\n\n", SHOWN);
  return cut === -1 ? [text, ""] : [text.slice(0, cut), text.slice(cut)];
}
