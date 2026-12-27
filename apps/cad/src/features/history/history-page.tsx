import type { ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { usePageParam, useSearchParamState } from "@open8/app-shell";
import { ErrorState, Forbidden, Input, LoadingState, PageHeader, Pagination } from "@open8/ui";
import { errorMessage, isForbidden } from "@open8/api-client";
import type { CadHistoryEntityType } from "@open8/types";

import { api, type CadAccess, type HistoryEntry, type LeoRecordType } from "../../lib/api";
import { canRunBoard, canSeeBoard, canSeeHistory } from "../../lib/access";
import { formatDate, formatTime } from "../../lib/dates";
import { canUseModule } from "../../lib/modules";
import { paths } from "../../lib/paths";
import { formatDuration } from "../dispatch/shared";
import { CharacterLink, RecordLink } from "../records/links";
import { FilterSelect, inAddress } from "../records/record-list";
import { recordStatusLabel } from "../records/shared";
import { useCad } from "../shell/cad-context";

const PAGE_SIZE = 50;

/** What can be looked back at, and who sees it: the same people the server sends it to. */
const kinds: { type: CadHistoryEntityType; label: string; shown: (access: CadAccess) => boolean }[] = [
  { type: "call", label: "Calls", shown: canRunBoard },
  { type: "unit", label: "Shifts", shown: canSeeBoard },
  { type: "bolo", label: "BOLOs", shown: (access) => canUseModule(access, "bolos") },
  { type: "warrant", label: "Warrants", shown: (access) => canUseModule(access, "warrants") },
  { type: "citation", label: "Citations", shown: (access) => canUseModule(access, "citations") },
  { type: "arrest", label: "Arrests", shown: (access) => canUseModule(access, "arrests") },
  { type: "note", label: "Deleted notes", shown: canRunBoard }
];

const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

/** What happened and is over: closed calls, shifts, past BOLOs and closed records. */
export function HistoryPage() {
  const access = useCad();
  const offered = kinds.filter(({ shown }) => shown(access));
  const [typeParam, setType] = useSearchParamState("type", "all", inAddress);
  const [fromParam, setFrom] = useSearchParamState("from", "", inAddress);
  const [toParam, setTo] = useSearchParamState("to", "", inAddress);
  const [page, setPage] = usePageParam();
  const type = offered.find((kind) => kind.type === typeParam)?.type;
  const from = isDay(fromParam) ? fromParam : "";
  const to = isDay(toParam) ? toParam : "";

  const query = useQuery({
    queryKey: ["cad", "history", { type, from, to, page }],
    queryFn: () =>
      api.listHistory({
        types: type && [type],
        from,
        to,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE
      }),
    placeholderData: keepPreviousData,
    enabled: canSeeHistory(access)
  });
  const { data } = query;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-4 py-5 sm:px-8">
        <PageHeader
          title="History"
          count={data?.total}
          actions={
            canSeeHistory(access) ? (
              <>
                {offered.length > 1 ? (
                  <FilterSelect
                    label="What to show"
                    value={type ?? "all"}
                    onChange={setType}
                    options={[
                      { value: "all", label: "Everything" },
                      ...offered.map((kind) => ({ value: kind.type, label: kind.label }))
                    ]}
                  />
                ) : null}
                <DayInput label="From" value={from} max={to} onChange={setFrom} />
                <DayInput label="to" value={to} min={from} onChange={setTo} />
              </>
            ) : null
          }
        />

        <div className="mt-4 pb-6">
          {!canSeeHistory(access) || isForbidden(query.error) ? (
            <Forbidden description="Your ranks don't let you look back at calls, shifts or records. Ask staff if you need to." />
          ) : !data ? (
            query.isError ? (
              <ErrorState description={errorMessage(query.error)} onRetry={() => void query.refetch()} />
            ) : (
              <LoadingState />
            )
          ) : data.entries.length === 0 ? (
            <p className="py-3 text-sm text-muted-foreground">
              {type || from || to
                ? "Nothing on those dates."
                : "Nothing yet. Closed calls, finished shifts and past records show up here."}
            </p>
          ) : (
            byDay(data.entries).map(([day, entries]) => (
              <section key={day} className="mb-5">
                <h2 className="font-sans text-label">{dayName(day)}</h2>
                <ul>
                  {entries.map((entry) => (
                    <Row key={`${entry.entityType}:${entry.id}`} entry={entry} />
                  ))}
                </ul>
              </section>
            ))
          )}

          {data && data.total > PAGE_SIZE ? (
            <Pagination page={page} pageCount={Math.ceil(data.total / PAGE_SIZE)} onPageChange={setPage} />
          ) : null}
          {data?.retentionDays != null ? (
            <p className="mt-4 text-[13px] text-muted-foreground">
              History goes back {data.retentionDays} {data.retentionDays === 1 ? "day" : "days"}.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function DayInput({
  label,
  value,
  onChange,
  ...bounds
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      {label}
      <Input
        type="date"
        value={value}
        min={bounds.min || undefined}
        max={bounds.max || undefined}
        onChange={(event) => onChange(event.target.value)}
        className="w-36 text-foreground"
      />
    </label>
  );
}

/** The entries of each day, in the order they came. */
function byDay(entries: HistoryEntry[]): [string, HistoryEntry[]][] {
  const days = new Map<string, HistoryEntry[]>();
  for (const entry of entries) {
    const day = new Date(entry.occurredAt).toDateString();
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  return [...days];
}

function dayName(day: string): string {
  const today = new Date();
  if (day === today.toDateString()) return "Today";
  today.setDate(today.getDate() - 1);
  return day === today.toDateString() ? "Yesterday" : formatDate(day);
}

function Row({ entry }: { entry: HistoryEntry }) {
  const { sentence, detail } = describe(entry, useCad());
  return (
    <li className="flex gap-4 py-2 text-sm leading-5">
      <time dateTime={entry.occurredAt} className="w-10 shrink-0 tabular-nums text-muted-foreground">
        {formatTime(entry.occurredAt)}
      </time>
      <div className="min-w-0 flex-1 break-words">
        <p>{sentence}</p>
        {detail ? <p className="line-clamp-2 text-[13px] text-muted-foreground">{detail}</p> : null}
      </div>
    </li>
  );
}

/** What happened, as a sentence with links to what it's about. */
function describe(entry: HistoryEntry, access: CadAccess): { sentence: ReactNode; detail?: ReactNode } {
  const person =
    entry.characterId && entry.characterName ? (
      <CharacterLink id={entry.characterId} name={entry.characterName} />
    ) : (
      "someone"
    );
  const call = (
    <RecordLink
      to={entry.callNumber !== null && canSeeBoard(access) ? paths.call(entry.callNumber) : null}
      className="font-semibold"
    >
      {entry.title} #{entry.callNumber}
    </RecordLink>
  );
  const record = (label: string) => (
    <RecordLink to={paths.record(entry.entityType as LeoRecordType, entry.id)} className="font-semibold">
      {label}
    </RecordLink>
  );
  // These carry the day they were written, so what became of them is a fact beside it.
  const outcome =
    entry.status && entry.status !== "issued" && entry.status !== "active"
      ? `Now ${recordStatusLabel(entry.status).toLowerCase()}.`
      : null;
  const charges = [entry.subtitle && `${entry.subtitle}.`, outcome].filter(Boolean).join(" ");

  switch (entry.entityType) {
    case "call":
      return { sentence: <>{call} was {entry.status === "cancelled" ? "cancelled" : "closed"}</> };
    case "unit":
      return {
        sentence: (
          <>
            <span className="font-semibold">{entry.title}</span> went off duty
          </>
        ),
        detail: [
          entry.subtitle,
          entry.startedAt && `on duty for ${shiftLength(entry.startedAt, entry.occurredAt)}`
        ]
          .filter(Boolean)
          .join(", ")
      };
    case "bolo":
      return {
        sentence: (
          <>
            BOLO{" "}
            <RecordLink to={paths.bolo(entry.id)} className="font-semibold">
              {entry.title}
            </RecordLink>{" "}
            on {entry.characterId ? person : <span className="text-callsign">{entry.subtitle}</span>}{" "}
            {entry.status === "expired" ? "ran out" : "was called off"}
          </>
        )
      };
    case "warrant":
    case "citation":
      return { sentence: <>{record(entry.entityType === "warrant" ? "Warrant" : "Citation")} issued for {person}</>, detail: charges };
    case "arrest":
      return { sentence: <>{record("Arrest")} of {person}</>, detail: charges };
    case "note":
      return { sentence: <>A note on {call} was deleted</>, detail: entry.subtitle };
  }
}

/** "45 min", "2h 05m" */
function shiftLength(from: string, to: string): string {
  const ms = new Date(to).getTime() - new Date(from).getTime();
  return ms < 3_600_000 ? `${Math.max(1, Math.round(ms / 60_000))} min` : formatDuration(ms);
}
