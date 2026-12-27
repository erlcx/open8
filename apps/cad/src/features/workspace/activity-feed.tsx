import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, ErrorState, LoadingState } from "@open8/ui";

import { api } from "../../lib/api";
import { errorMessage } from "@open8/api-client";
import { formatDateTime } from "../../lib/dates";
import { SectionEmpty, SectionHeading } from "./section";

/** Humanize an audit action key (`call.unit_assigned` → "Unit assigned"). */
function actionLabel(action: string): string {
  const tail = action.includes(".") ? action.slice(action.indexOf(".") + 1) : action;
  const words = tail.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Who did what, and when, for one CAD entity (from the audit log, for `cad.records.read`).
 * The latest entry always shows, so nothing looks unattributed; the button shows the rest.
 */
export function ActivityFeed({
  objectType,
  objectId,
  canView
}: {
  objectType: string;
  objectId: string;
  canView: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  const activity = useQuery({
    queryKey: ["cad", "activity", objectType, objectId],
    queryFn: () => api.getActivity(objectType, objectId),
    enabled: canView
  });

  if (!canView) return null;

  const entries = activity.data ?? [];
  const shown = expanded ? entries : entries.slice(0, 1);

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <SectionHeading>History</SectionHeading>
        {entries.length > 1 ? (
          <Button variant="ghost" size="xs" className="ml-auto" onClick={() => setExpanded((value) => !value)}>
            {expanded ? "Show less" : `Show all ${entries.length}`}
          </Button>
        ) : null}
      </div>

      {activity.isPending ? (
        <LoadingState label="Loading activity…" className="py-6" />
      ) : activity.isError ? (
        <ErrorState
          title="Couldn't load activity"
          description={errorMessage(activity.error)}
          onRetry={() => void activity.refetch()}
          className="px-4 py-6"
        />
      ) : entries.length === 0 ? (
        <SectionEmpty>Nothing yet.</SectionEmpty>
      ) : (
        <ul className="space-y-1">
          {shown.map((entry) => (
            <li key={entry.id} className="flex gap-3 text-sm">
              <span className="min-w-0 flex-1">
                {actionLabel(entry.action)}{" "}
                <span className="text-muted-foreground">
                  {entry.actorName ? `by ${entry.actorName}` : "automatically"}
                  {entry.reason ? `, ${entry.reason}` : ""}
                </span>
              </span>
              <time className="shrink-0 text-muted-foreground" dateTime={entry.createdAt}>
                {formatDateTime(entry.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
