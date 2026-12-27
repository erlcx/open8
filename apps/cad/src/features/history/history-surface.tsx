import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Button,
  cn,
  ErrorState,
  Input,
  LoadingState
} from "@open8/ui";
import { cadHistoryEntityTypes, type CadHistoryEntityType } from "@open8/types";

import { api, type HistoryEntry } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { formatDateTime } from "../../lib/dates";
import { PanelEmpty, TextLink } from "../workspace/section";
import { useWorkspace } from "../workspace/workspace-context";
import { openCallDetail } from "../dispatch/calls-surface";
import { openBolo } from "../records/bolos-surface";
import { openCivilian } from "../records/civilians-surface";
import { openRecordDetail } from "../records/records-surface";
import { recordStatusLabel } from "../records/shared";

const PAGE_SIZE = 50;

const STATUS_LABELS: Record<string, string> = {
  inactive: "Called off",
  "off duty": "Ended"
};

const TYPE_LABELS: Record<CadHistoryEntityType, string> = {
  call: "Calls",
  unit: "Units",
  bolo: "BOLOs",
  warrant: "Warrants",
  citation: "Citations",
  arrest: "Arrests",
  note: "Notes"
};

/**
 * Closed and past CAD entries: resolved calls, ended duty sessions, old BOLOs, closed
 * records and removed notes, filtered by type and date. The server only returns what is
 * inside the community's retention window. Rows open what they refer to.
 */
export function HistorySurface({ access }: SurfaceProps) {
  const ws = useWorkspace();
  const [selected, setSelected] = useState<Set<CadHistoryEntityType>>(new Set());

  const canOpenCalls = ws.canOpenSurface("dispatch-calls");
  const canOpenCivilians = ws.canOpenSurface("civilians");

  /** Open the record, BOLO or call a history entry refers to. */
  const openEntry = (entry: HistoryEntry): (() => void) | undefined => {
    switch (entry.entityType) {
      case "warrant":
      case "citation":
      case "arrest": {
        // Bound outside the closure: the switch narrowing doesn't survive into a
        // deferred callback.
        const recordType = entry.entityType;
        return () => openRecordDetail(ws, access, recordType, entry.id, entry.characterName);
      }
      case "bolo":
        return () => openBolo(ws, access, entry.id, entry.title);
      case "call":
      case "note":
        // A call row is the call itself; a note row is a dispatch note written on
        // one — both land the operator on the same call.
        if (!entry.callId || !canOpenCalls) return undefined;
        return () => openCallDetail(ws, access, entry.callId!);
      default:
        return undefined;
    }
  };

  const openCharacter = (entry: HistoryEntry): (() => void) | undefined => {
    if (!entry.characterId || !canOpenCivilians) return undefined;
    return () => openCivilian(ws, access, entry.characterId!, entry.characterName);
  };

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);

  const types = [...selected];
  const query = useQuery({
    queryKey: ["cad", "history", types, from, to, page],
    queryFn: () =>
      api.listHistory({
        types: types.length > 0 ? types : undefined,
        from: from || undefined,
        to: to || undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE
      }),
    placeholderData: keepPreviousData
  });

  function toggleType(type: CadHistoryEntityType) {
    setPage(0);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }

  const data = query.data;
  const total = data?.total ?? 0;
  const start = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const end = data ? page * PAGE_SIZE + data.entries.length : 0;

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 px-4 pb-2">
        <div className="flex flex-wrap gap-1.5">
          {cadHistoryEntityTypes.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => toggleType(type)}
              aria-pressed={selected.has(type)}
              className={cn(
                "h-8 rounded px-3 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selected.has(type)
                  ? "bg-foreground text-background"
                  : "bg-secondary hover:bg-accent"
              )}
            >
              {TYPE_LABELS[type]}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            From
            <Input
              type="date"
              value={from}
              onChange={(event) => {
                setPage(0);
                setFrom(event.target.value);
              }}
              className="h-8 w-36"
            />
          </label>
          <label className="flex items-center gap-2">
            to
            <Input
              type="date"
              value={to}
              onChange={(event) => {
                setPage(0);
                setTo(event.target.value);
              }}
              className="h-8 w-36"
            />
          </label>
          {data?.retentionDays != null ? (
            <span className="text-muted-foreground">Goes back {data.retentionDays} days</span>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {query.isPending ? (
          <LoadingState label="Loading history…" />
        ) : query.isError ? (
          <ErrorState
            title="Couldn't load history"
            description={errorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
        ) : query.data.entries.length === 0 ? (
          <PanelEmpty
            title="Nothing here yet"
            description={
              types.length > 0 || from || to
                ? "Try other dates or types."
                : "Closed calls, duty sessions and records show up here."
            }
          />
        ) : (
          <ul>
            {query.data.entries.map((entry) => (
              <HistoryRow
                key={`${entry.entityType}:${entry.id}`}
                entry={entry}
                onOpen={openEntry(entry)}
                onOpenCharacter={openCharacter(entry)}
              />
            ))}
          </ul>
        )}
      </div>

      {total > PAGE_SIZE ? (
        <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm text-muted-foreground">
          <span>
            {start} to {end} of {total}
          </span>
          <div className="flex gap-1">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 0 || query.isFetching}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={end >= total || query.isFetching}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function HistoryRow({
  entry,
  onOpen,
  onOpenCharacter
}: {
  entry: HistoryEntry;
  onOpen?: () => void;
  onOpenCharacter?: () => void;
}) {
  const details = [
    entry.subtitle === entry.characterName ? null : entry.subtitle,
    entry.callNumber !== null && entry.entityType !== "call" && entry.entityType !== "note"
      ? `call #${entry.callNumber}`
      : null
  ].filter(Boolean);
  return (
    <li className="flex items-start gap-3 px-4 py-2 text-sm">
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">
          {onOpen ? <TextLink onClick={onOpen}>{entry.title}</TextLink> : entry.title}
        </p>
        {details.length > 0 || entry.characterName ? (
          <p className="truncate text-muted-foreground">
            {details.join(", ")}
            {details.length > 0 && entry.characterName ? ", " : null}
            {entry.characterName && onOpenCharacter ? (
              <TextLink onClick={onOpenCharacter} className="font-normal">
                {entry.characterName}
              </TextLink>
            ) : (
              entry.characterName
            )}
          </p>
        ) : null}
      </div>
      <div className="shrink-0 text-right text-muted-foreground">
        <time dateTime={entry.occurredAt}>{formatDateTime(entry.occurredAt)}</time>
        {entry.status ? (
          <p>{STATUS_LABELS[entry.status] ?? recordStatusLabel(entry.status)}</p>
        ) : null}
      </div>
    </li>
  );
}
