import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronDown, Plus, X } from "lucide-react";
import {
  Button,
  Card,
  Combobox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  Forbidden,
  IconButton,
  Input,
  LoadingState,
  PageHeader,
  Pagination,
  PersonAvatar,
  Stack,
  cn
} from "@open8/ui";
import type { AuditActionType, AuditArea } from "@open8/types";
import { errorMessage } from "@open8/api-client";

import type { AuditLogEntry } from "../../lib/api";
import { useAuditLogFilterOptions, useAuditLogs } from "../../lib/audit";
import { formatDateTime } from "../../lib/format";
import { usePageParam } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";
import {
  actionOptions,
  actionsMatching,
  auditAreaLabel,
  changesIn,
  describeEntry,
  named,
  whoDidIt,
  type FieldChange,
  type Names,
  type SentencePart
} from "./audit-meta";

const PAGE_SIZE = 50;

/** The filters to add, and what each one keeps in the address, so a filtered log can be sent as a link. */
const FILTERS = {
  person: { label: "Person", params: ["actorId"] },
  action: { label: "What happened", params: ["action"] },
  area: { label: "Part of the site", params: ["area"] },
  dates: { label: "Dates", params: ["from", "to"] }
} as const;
type Filter = keyof typeof FILTERS;
type Param = (typeof FILTERS)[Filter]["params"][number] | "objectId" | "q";

export function AuditLogPage() {
  const { viewer } = useCommunityContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = usePageParam();
  /** Chosen from the menu, but without a value yet. */
  const [adding, setAdding] = useState<Filter | null>(null);

  const param = (key: Param) => searchParams.get(key) || undefined;
  const search = param("q");
  const aboutId = param("objectId");
  const offset = (page - 1) * PAGE_SIZE;

  const logs = useAuditLogs(
    {
      actorId: param("actorId"),
      area: param("area") as AuditArea | undefined,
      action: param("action") as AuditActionType | undefined,
      q: search,
      qActions: search ? actionsMatching(search) : undefined,
      objectId: aboutId,
      from: startOfDay(param("from")),
      to: startOfDay(param("to")),
      limit: PAGE_SIZE,
      offset
    },
    { enabled: viewer.canReadAudit }
  );
  const options = useAuditLogFilterOptions({ enabled: viewer.canReadAudit });

  function setParams(changes: Partial<Record<Param, string>>) {
    setSearchParams(
      (previous: URLSearchParams) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        next.delete("page");
        return next;
      },
      { replace: true }
    );
  }

  if (!viewer.canReadAudit) {
    return (
      <Stack gap="lg">
        <PageHeader title="Activity log" />
        <Forbidden description="Your ranks don't let you see the activity log." />
      </Stack>
    );
  }

  const filters = Object.keys(FILTERS) as Filter[];
  const shown = filters.filter((filter) => filter === adding || FILTERS[filter].params.some(param));
  const hidden = filters.filter((filter) => !shown.includes(filter));
  const removeFilter = (filter: Filter) => {
    if (filter === adding) setAdding(null);
    setParams(Object.fromEntries(FILTERS[filter].params.map((key) => [key, ""])));
  };
  const narrowed = Boolean(search || aboutId || shown.length > 0);

  const names = logs.data?.names ?? {};
  const total = logs.data?.total ?? 0;

  const controls: Record<Filter, ReactNode> = {
    person: (
      <Combobox
        options={(options.data?.actors ?? []).map((actor) => ({
          value: actor.id,
          label: actor.displayName,
          icon: <PersonAvatar src={actor.imageUrl} name={actor.displayName} size="sm" />
        }))}
        value={param("actorId")}
        onChange={(actorId) => setParams({ actorId })}
        placeholder="Choose a person"
        searchPlaceholder="Search people"
        emptyText="Nobody by that name"
        defaultOpen={adding === "person"}
        aria-label="Person"
      />
    ),
    action: (
      <Combobox
        options={actionOptions}
        value={param("action")}
        onChange={(action) => setParams({ action })}
        placeholder="Choose what happened"
        searchPlaceholder="Banned"
        emptyText="Nothing like that"
        defaultOpen={adding === "action"}
        aria-label="What happened"
      />
    ),
    area: (
      <Combobox
        options={Object.entries(auditAreaLabel).map(([value, label]) => ({ value, label }))}
        value={param("area")}
        onChange={(area) => setParams({ area })}
        placeholder="Choose a part"
        searchPlaceholder="Departments"
        emptyText="Nothing like that"
        defaultOpen={adding === "area"}
        aria-label="Part of the site"
      />
    ),
    dates: (
      <>
        <Input
          type="date"
          className="min-w-0 px-2"
          value={param("from") ?? ""}
          max={param("to")}
          onChange={(event) => setParams({ from: event.target.value })}
          aria-label="From"
        />
        <span className="text-sm text-muted-foreground">to</span>
        <Input
          type="date"
          className="min-w-0 px-2"
          value={param("to") ?? ""}
          min={param("from")}
          onChange={(event) => setParams({ to: event.target.value })}
          aria-label="To"
        />
      </>
    )
  };

  return (
    <Stack gap="lg">
      <PageHeader
        title="Activity log"
        description={
          aboutId && logs.data ? (
            <>
              Everything about <Part part={named(aboutId, names) ?? { text: "something that was deleted" }} />
              {". "}
              <button
                type="button"
                onClick={() => setParams({ objectId: "" })}
                className="rounded-sm text-foreground underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                Show all activity
              </button>
            </>
          ) : null
        }
        actions={
          <>
            <SearchBox value={search ?? ""} onSearch={(q) => setParams({ q })} />
            {hidden.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline">
                    <Plus aria-hidden />
                    Add filter
                  </Button>
                </DropdownMenuTrigger>
                {/* The new control takes the focus, not the button. */}
                <DropdownMenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
                  {hidden.map((filter) => (
                    <DropdownMenuItem key={filter} onSelect={() => setAdding(filter)}>
                      {FILTERS[filter].label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      />

      {shown.length > 0 ? (
        <div className="flex flex-wrap gap-3">
          {shown.map((filter) => (
            <div
              key={filter}
              className={cn("flex w-full items-center gap-1.5", filter === "dates" ? "sm:w-96" : "sm:w-72")}
            >
              {controls[filter]}
              <IconButton
                size="sm"
                label={`Remove filter: ${FILTERS[filter].label.toLowerCase()}`}
                onClick={() => removeFilter(filter)}
              >
                <X aria-hidden />
              </IconButton>
            </div>
          ))}
        </div>
      ) : null}

      {logs.isPending ? (
        <LoadingState label="Loading activity…" />
      ) : logs.isError ? (
        <ErrorState description={errorMessage(logs.error)} onRetry={() => logs.refetch()} />
      ) : total === 0 ? (
        <EmptyState
          title={narrowed ? "Nothing found" : "Nothing has happened yet"}
          description={narrowed ? undefined : "Changes that members and staff make show up here."}
        />
      ) : (
        <>
          {groupByDay(logs.data.entries).map(({ day, entries }) => (
            <section key={day} aria-label={day}>
              <h2 className="mb-2 font-sans text-sm font-semibold">{day}</h2>
              <Card>
                <ul className="divide-y divide-border">
                  {entries.map((entry) => (
                    <Line key={entry.id} entry={entry} names={names} />
                  ))}
                </ul>
              </Card>
            </section>
          ))}
          {total > PAGE_SIZE ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {offset + 1} to {Math.min(offset + PAGE_SIZE, total)} of {total}
              </p>
              <Pagination page={page} pageCount={Math.ceil(total / PAGE_SIZE)} onPageChange={setPage} />
            </div>
          ) : null}
        </>
      )}
    </Stack>
  );
}

function SearchBox({ value, onSearch }: { value: string; onSearch: (value: string) => void }) {
  const [text, setText] = useState(value);

  // One request once they stop typing, rather than one for each letter.
  useEffect(() => {
    const next = text.trim();
    if (next === value) return;
    const id = setTimeout(() => onSearch(next), 300);
    return () => clearTimeout(id);
  }, [text, value, onSearch]);

  return (
    <Input
      type="search"
      value={text}
      onChange={(event) => setText(event.target.value)}
      placeholder="Diego Petrov"
      maxLength={100}
      className="w-52 sm:w-64"
      aria-label="Search activity"
    />
  );
}

/** A day someone picked, as the moment it starts where they are. */
function startOfDay(day: string | undefined): string | undefined {
  const date = day ? new Date(`${day}T00:00`) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
}

function groupByDay(entries: AuditLogEntry[]): { day: string; entries: AuditLogEntry[] }[] {
  const groups: { day: string; entries: AuditLogEntry[] }[] = [];
  for (const entry of entries) {
    const day = dayName(new Date(entry.createdAt));
    const last = groups.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else groups.push({ day, entries: [entry] });
  }
  return groups;
}

function dayName(date: Date): string {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "short", day: "numeric" });
}

function Part({ part: { text, name, to } }: { part: SentencePart }) {
  if (to) {
    return (
      <Link
        to={to}
        className="rounded-sm font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {text}
      </Link>
    );
  }
  return <span className={name ? "font-medium text-foreground" : undefined}>{text}</span>;
}

function Line({ entry, names }: { entry: AuditLogEntry; names: Names }) {
  const [open, setOpen] = useState(false);
  const who = whoDidIt(entry, names);
  const changes = changesIn(entry);
  const hasDetails = changes.length > 0 || Boolean(entry.reason);
  const detailsId = `activity-${entry.id}`;

  return (
    <li className="text-sm text-muted-foreground">
      <div className="flex items-start gap-3 py-2.5 pl-5 pr-3">
        <PersonAvatar src={who.imageUrl} name={who.text} size="sm" />
        <p className="min-w-0 flex-1 self-center break-words">
          {[who, { text: " " }, ...describeEntry(entry, names)].map((part, index) => (
            <Part key={index} part={part} />
          ))}
        </p>
        <time
          dateTime={entry.createdAt}
          title={formatDateTime(entry.createdAt)}
          className="shrink-0 self-center tabular-nums"
        >
          {new Date(entry.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
        </time>
        {hasDetails ? (
          <IconButton
            size="xs"
            label={open ? "Hide details" : "Show details"}
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen(!open)}
          >
            <ChevronDown aria-hidden className={cn("transition-transform", open && "rotate-180")} />
          </IconButton>
        ) : (
          <span aria-hidden className="size-7 shrink-0" />
        )}
      </div>
      {open ? (
        <dl id={detailsId} className="flex flex-col gap-3 pb-4 pl-5 pr-5 sm:pl-14">
          {entry.reason ? (
            <div>
              <dt className="font-medium">Reason</dt>
              <dd className="whitespace-pre-line break-words text-foreground">{entry.reason}</dd>
            </div>
          ) : null}
          {changes.map((change) => (
            <Change key={change.label} change={change} />
          ))}
        </dl>
      ) : null}
    </li>
  );
}

function Change({ change: { label, before, after } }: { change: FieldChange }) {
  return (
    <div>
      <dt className="font-medium">{label}</dt>
      {before ? (
        <dd className="whitespace-pre-line break-words">
          <span className="sr-only">Before: </span>
          <del className="decoration-muted-foreground/60">{before}</del>
        </dd>
      ) : null}
      <dd className="whitespace-pre-line break-words text-foreground">
        <span className="sr-only">After: </span>
        {after}
      </dd>
    </div>
  );
}
