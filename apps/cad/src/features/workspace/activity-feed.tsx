import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, History } from "lucide-react";
import { Button, ErrorState, LoadingState, Timeline, TimelineItem } from "@openten8/ui";

import { api } from "../../lib/api";
import { errorMessage } from "@openten8/api-client";
import { SectionEmpty, SectionHeading } from "./section";

/** Humanize an audit action key (`call.unit_assigned` → "Unit assigned"). */
function actionLabel(action: string): string {
  const tail = action.includes(".") ? action.slice(action.indexOf(".") + 1) : action;
  const words = tail.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * "Who did what, when" for one CAD entity, backed by the audit log and gated on
 * `cad.records.read` (the panel is only rendered when `canView`).
 *
 * Attribution is the whole point of this panel, so the latest entry is always
 * visible — it used to sit behind a collapsed "Show activity" toggle, which made
 * every record look unattributed until you went looking. The toggle now only
 * expands the rest of the trail.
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
    <section className="space-y-2 border-t border-border pt-4">
      <div className="flex items-center gap-2">
        <SectionHeading icon={<History aria-hidden />}>Activity</SectionHeading>
        {entries.length > 1 ? (
          <Button variant="ghost" size="xs" className="ml-auto" onClick={() => setExpanded((value) => !value)}>
            {expanded ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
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
        <SectionEmpty
          icon={<History aria-hidden />}
          title="No recorded activity"
          description="Actions taken on this record show up here."
        />
      ) : (
        <Timeline>
          {shown.map((entry, index) => (
            <TimelineItem
              key={entry.id}
              last={index === shown.length - 1}
              title={actionLabel(entry.action)}
              time={new Date(entry.createdAt).toLocaleString()}
            >
              {entry.actorName ?? "System"}
              {entry.reason ? ` · ${entry.reason}` : ""}
            </TimelineItem>
          ))}
        </Timeline>
      )}
    </section>
  );
}
