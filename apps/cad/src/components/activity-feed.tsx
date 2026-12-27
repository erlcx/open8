import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, ErrorState, LoadingState } from "@open8/ui";

import { api, type CadActivityEntry } from "../lib/api";
import { errorMessage } from "@open8/api-client";
import { formatDateTime } from "../lib/dates";
import { SectionEmpty, SectionHeading } from "./section";

/** What each audited action was, told as "<someone> …". */
const did: Record<string, string> = {
  created: "added this",
  updated: "made changes",
  archived: "deleted this",
  deactivated: "called it off",
  filed: "filed it",
  flagged: "flagged it",
  flag_cleared: "cleared a flag",
  note_added: "added a note",
  note_removed: "deleted a note",
  patient_note_added: "added a patient",
  patient_note_removed: "deleted a patient",
  rescue_logged: "added to the rescue log",
  rescue_removed: "deleted from the rescue log",
  status_changed: "changed the status",
  unit_assigned: "sent a unit",
  unit_cleared: "took a unit off",
  closed: "closed it",
  cancelled: "cancelled it"
};

function sentence({ action, metadata }: CadActivityEntry): string {
  if (typeof metadata.status === "string") return `marked it ${metadata.status}`;
  const verb = action.slice(action.indexOf(".") + 1);
  if (typeof metadata.flag === "string") {
    return verb === "flagged" ? `flagged it: ${metadata.flag}` : `cleared the flag: ${metadata.flag}`;
  }
  return did[verb] ?? verb.replace(/_/g, " ");
}

const PREVIEW = 3;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Who did what, and when, for one CAD entity (from the audit log, for `cad.records.read`).
 * The latest few always show, so nothing looks unattributed; the button shows the rest.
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
  const shown = expanded ? entries : entries.slice(0, PREVIEW);

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2">
        <SectionHeading>Activity</SectionHeading>
        {entries.length > PREVIEW ? (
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
              <span className="min-w-0 flex-1 break-words">
                {entry.actorName ? `${entry.actorName} ` : ""}
                <span className="text-muted-foreground">
                  {entry.actorName ? sentence(entry) : capitalize(sentence(entry))}
                  {entry.reason ? `. ${entry.reason}` : ""}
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
