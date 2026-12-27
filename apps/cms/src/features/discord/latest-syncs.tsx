import { useState } from "react";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  StatusIndicator
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { useDiscordEvents } from "../../lib/discord";
import { formatDateTime } from "../../lib/format";

const SHOWN = 5;

/** The bot's latest syncs, so a failed one can be found. */
export function LatestSyncs() {
  const events = useDiscordEvents();
  const [showAll, setShowAll] = useState(false);

  return (
    <section>
      <h2 className="mb-3 text-[17px] font-semibold leading-6">Latest syncs</h2>
      {events.isPending ? (
        <LoadingState label="Loading syncs…" />
      ) : events.isError ? (
        <ErrorState description={errorMessage(events.error)} onRetry={() => events.refetch()} />
      ) : events.data.length === 0 ? (
        <EmptyState title="Nothing has synced yet" />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {(showAll ? events.data : events.data.slice(0, SHOWN)).map((event) => (
              <li key={event.id} className="flex items-start justify-between gap-4 px-5 py-2.5 text-sm">
                <div className="min-w-0">
                  <span className="flex flex-wrap items-center gap-x-3">
                    {KIND_LABELS[event.kind] ?? "Sync"}
                    {event.status === "error" ? (
                      <StatusIndicator tone="error" label="Failed" />
                    ) : null}
                  </span>
                  {event.error || event.detail ? (
                    <p className="break-words text-muted-foreground">{event.error ?? event.detail}</p>
                  ) : null}
                </div>
                <time dateTime={event.createdAt} className="shrink-0 text-muted-foreground">
                  {formatDateTime(event.createdAt)}
                </time>
              </li>
            ))}
          </ul>
          {!showAll && events.data.length > SHOWN ? (
            <div className="border-t border-border px-2 py-1.5">
              <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
                Show all {events.data.length}
              </Button>
            </div>
          ) : null}
        </Card>
      )}
    </section>
  );
}

const KIND_LABELS: Record<string, string> = {
  member_reconcile: "One member's roles",
  community_resync: "Everyone's roles",
  connection: "Connection to the server"
};
