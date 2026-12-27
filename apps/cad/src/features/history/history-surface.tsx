import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import {
  Badge,
  Button,
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  LoadingState
} from "@open8/ui";
import { cadHistoryEntityTypes, type CadHistoryEntityType } from "@open8/types";

import { api, type HistoryEntry } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { PanelEmpty } from "../workspace/section";
import { useWorkspace } from "../workspace/workspace-context";
import { openCallDetail } from "../dispatch/calls-surface";
import { openBolo } from "../records/bolos-surface";
import { openCivilian } from "../records/civilians-surface";
import { openRecordDetail } from "../records/records-surface";

const PAGE_SIZE = 50;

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
 * The CAD history panel: a filterable, paginated read over closed/inactive
 * CAD entities (resolved/cancelled calls, completed unit sessions, past BOLOs, closed
 * warrants/citations, arrests, and removed dispatch notes). Retention is a
 * non-destructive read window — the server only returns history within the
 * community's retention window.
 *
 * Every row that carries an id opens the thing it refers to: records and BOLOs open
 * their own float, calls (and the dispatch notes written on them) open the calls
 * board, and any row naming a character cross-links to that civilian's profile.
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
      <div className="space-y-2 border-b border-border px-3 py-2">
        <div className="flex flex-wrap gap-1.5">
          {cadHistoryEntityTypes.map((type) => {
            const active = selected.has(type);
            return (
              <button
                key={type}
                type="button"
                onClick={() => toggleType(type)}
                className="outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-full"
                aria-pressed={active}
              >
                <Badge variant={active ? "primary" : "outline"}>{TYPE_LABELS[type]}</Badge>
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field>
            <FieldLabel className="text-xs">From</FieldLabel>
            <FieldControl>
              <Input
                type="date"
                value={from}
                onChange={(event) => {
                  setPage(0);
                  setFrom(event.target.value);
                }}
                className="h-8"
              />
            </FieldControl>
          </Field>
          <Field>
            <FieldLabel className="text-xs">To</FieldLabel>
            <FieldControl>
              <Input
                type="date"
                value={to}
                onChange={(event) => {
                  setPage(0);
                  setTo(event.target.value);
                }}
                className="h-8"
              />
            </FieldControl>
          </Field>
        </div>
        {data?.retentionDays != null ? (
          <p className="text-xs text-muted-foreground">
            History older than {data.retentionDays} days isn't shown.
          </p>
        ) : null}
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
            icon={<History aria-hidden />}
            title="Nothing in this window"
            description="Closed calls, finished duty sessions, past BOLOs and closed records land here. Widen the date range or clear the type filters."
          />
        ) : (
          <ul className="divide-y divide-border">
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

      <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
        <span>{total === 0 ? "No results" : `Showing ${start}–${end} of ${total}`}</span>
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
  return (
    <li className="flex items-start gap-3 px-3 py-2.5 transition-colors hover:bg-accent/40">
      <span className="min-w-0 flex-1">
        {onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            className="block max-w-full truncate text-left text-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:underline"
          >
            {entry.title}
          </button>
        ) : (
          <span className="block truncate text-sm font-medium">{entry.title}</span>
        )}
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {new Date(entry.occurredAt).toLocaleString()}
          {entry.subtitle ? ` · ${entry.subtitle}` : ""}
          {entry.callNumber !== null && entry.entityType !== "call" ? ` · call #${entry.callNumber}` : ""}
        </span>
        {entry.characterName ? (
          <span className="mt-0.5 block text-xs">
            {onOpenCharacter ? (
              <button
                type="button"
                onClick={onOpenCharacter}
                className="text-primary underline-offset-2 outline-none hover:underline focus-visible:underline"
              >
                {entry.characterName}
              </button>
            ) : (
              <span className="text-muted-foreground">{entry.characterName}</span>
            )}
          </span>
        ) : null}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <Badge variant="outline">{TYPE_LABELS[entry.entityType]}</Badge>
        {entry.status ? <span className="text-xs text-muted-foreground">{entry.status}</span> : null}
      </span>
    </li>
  );
}
