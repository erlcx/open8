import { useState, type ReactNode } from "react";
import { Button, Card, CardTitle, ErrorState, LoadingState } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { MemberHistoryEntry } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useMemberHistory } from "../../lib/members";
import { humanize } from "./member-json";

const FIRST = 10;

/** What happened to someone here, newest first, a sentence each. */
export function MemberHistoryCard({ membershipId, accountId }: { membershipId: string; accountId: string }) {
  const query = useMemberHistory(membershipId);
  const [all, setAll] = useState(false);

  if (query.isPending) return <LoadingState label="Loading history…" />;
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }
  if (query.data.length === 0) return null;
  const shown = all ? query.data : query.data.slice(0, FIRST);

  return (
    <Card>
      <CardTitle className="px-5 pb-3 pt-5">History</CardTitle>
      <ol className="divide-y divide-border border-t border-border text-sm">
        {shown.map((entry) => (
          <li key={entry.id} className="flex flex-col gap-x-6 px-5 py-2.5 sm:flex-row sm:justify-between">
            <div className="min-w-0 break-words">
              <Sentence entry={entry} accountId={accountId} />
              {entry.reason ? <p className="text-muted-foreground">“{entry.reason}”</p> : null}
            </div>
            <time dateTime={entry.createdAt} className="shrink-0 text-muted-foreground">
              {formatDate(entry.createdAt)}
            </time>
          </li>
        ))}
      </ol>
      {shown.length < query.data.length ? (
        <div className="border-t border-border px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => setAll(true)}>
            Show all {query.data.length}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

function Sentence({ entry, accountId }: { entry: MemberHistoryEntry; accountId: string }) {
  const did = whatHappened(entry);
  // Someone who does it to themselves joined, or put themselves somewhere: either way, no "by".
  if (entry.actor && entry.actor.id !== accountId && did.by) {
    return (
      <p>
        <span className="font-semibold">{entry.actor.displayName}</span> {did.by}
      </p>
    );
  }
  return <p>{did.alone}</p>;
}

/** The two ways to say it: after the name of who did it, and without one. */
function whatHappened(entry: MemberHistoryEntry): { by?: ReactNode; alone: ReactNode } {
  const department = entry.department ? (entry.department.shortName ?? entry.department.name) : null;
  const where = department ? ` in ${department}` : "";
  const place = department ?? "a department";
  const rank = entry.rank?.name ?? "a rank that's gone now";
  const { callsign } = entry.metadata;

  switch (entry.metadata.change ?? entry.action) {
    case "member.invited":
      return { by: "added them", alone: "Added" };
    case "member.joined":
      return { alone: "Joined" };
    case "member.approved":
      return { by: "accepted their application", alone: "Joined through an application" };
    case "member.suspended":
      return { by: "suspended them", alone: "Suspended" };
    case "member.removed":
      return { by: "removed them", alone: "Removed" };
    case "member.banned":
      return { by: "banned them", alone: "Banned" };
    case "member.restored":
      return { by: "brought them back", alone: "Brought back" };
    case "member.notes_updated":
      return { by: "changed the staff notes", alone: "Staff notes changed" };
    case "member_promoted":
      return { by: `made them ${rank}${where}`, alone: `Became ${rank}${where}` };
    case "member_demoted":
      return { by: `took away their rank of ${rank}${where}`, alone: `No longer ${rank}${where}` };
    case "member_assigned":
      return { by: `added them to ${place}`, alone: `Added to ${place}` };
    case "member_removed":
      return { by: `removed them from ${place}`, alone: `Left ${place}` };
    case "member_callsign_set":
      return typeof callsign === "string"
        ? { by: `gave them the callsign ${callsign}`, alone: `Got the callsign ${callsign}` }
        : { by: `took away their callsign${where}`, alone: `Callsign${where} taken away` };
    default:
      return { alone: humanize(entry.action.replace(/^\w+\./, "")) };
  }
}
