import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SlidersHorizontal } from "lucide-react";
import {
  Button,
  Card,
  Combobox,
  DescriptionItem,
  DescriptionList,
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  EmptyState,
  ErrorState,
  Forbidden,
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
  auditAreaLabel,
  changesIn,
  describeEntry,
  objectTypeLabel,
  whoDidIt
} from "./audit-meta";

const PAGE_SIZE = 50;

/** Every filter is in the address, so a filtered log is a link you can send. */
const FILTER_KEYS = ["actorId", "area", "action", "objectType", "objectId", "from", "to"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

export function AuditLogPage() {
  const { viewer } = useCommunityContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = usePageParam();
  const [selected, setSelected] = useState<AuditLogEntry | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const filter = (key: FilterKey) => searchParams.get(key) || undefined;
  const activeCount = FILTER_KEYS.filter(filter).length;
  const offset = (page - 1) * PAGE_SIZE;

  const logs = useAuditLogs(
    {
      actorId: filter("actorId"),
      area: filter("area") as AuditArea | undefined,
      action: filter("action") as AuditActionType | undefined,
      objectType: filter("objectType"),
      objectId: filter("objectId"),
      from: filter("from"),
      to: filter("to"),
      limit: PAGE_SIZE,
      offset
    },
    { enabled: viewer.canReadAudit }
  );
  const options = useAuditLogFilterOptions({ enabled: viewer.canReadAudit });

  function setFilters(changes: Partial<Record<FilterKey, string>>) {
    setSearchParams((previous: URLSearchParams) => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      next.delete("page");
      return next;
    });
  }
  const onlyFilter = (changes: Partial<Record<FilterKey, string>>) =>
    setFilters({ ...Object.fromEntries(FILTER_KEYS.map((key) => [key, ""])), ...changes });

  if (!viewer.canReadAudit) {
    return (
      <Stack gap="lg">
        <PageHeader title="Audit log" />
        <Forbidden description="You don't have permission to view the audit log." />
      </Stack>
    );
  }

  const names = logs.data?.names ?? {};
  const total = logs.data?.total ?? 0;
  const about = filter("objectId") ? logs.data?.entries[0] : undefined;

  return (
    <Stack gap="lg">
      <PageHeader
        title="Audit log"
        actions={
          <Button
            variant="outline"
            className="md:hidden"
            aria-expanded={filtersOpen}
            aria-controls="audit-filters"
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            <SlidersHorizontal />
            {activeCount ? `Filters (${activeCount})` : "Filters"}
          </Button>
        }
      />

      <div
        id="audit-filters"
        className={cn("grid-cols-2 gap-3 md:grid md:grid-cols-3 xl:grid-cols-[1fr_1fr_1.8fr_1fr_20rem]", filtersOpen ? "grid" : "hidden")}
      >
        <Combobox
          options={[
            { value: "", label: "Anyone" },
            ...(options.data?.actors ?? []).map((actor) => ({
              value: actor.id,
              label: actor.displayName,
              icon: <PersonAvatar src={actor.imageUrl} name={actor.displayName} size="sm" />
            }))
          ]}
          value={filter("actorId") ?? ""}
          onChange={(actorId) => setFilters({ actorId })}
          placeholder="Anyone"
          searchPlaceholder="Search people"
          emptyText="Nobody by that name"
          aria-label="Filter by person"
        />
        <Combobox
          options={[
            { value: "", label: "All areas" },
            ...Object.entries(auditAreaLabel).map(([value, label]) => ({ value, label }))
          ]}
          value={filter("area") ?? ""}
          onChange={(area) => setFilters({ area })}
          placeholder="All areas"
          searchPlaceholder="Search areas"
          aria-label="Filter by area"
        />
        <Combobox
          options={[{ value: "", label: "All actions" }, ...actionOptions]}
          value={filter("action") ?? ""}
          onChange={(action) => setFilters({ action })}
          placeholder="All actions"
          searchPlaceholder="Search actions"
          aria-label="Filter by action"
        />
        <Combobox
          options={[
            { value: "", label: "Everything" },
            ...(options.data?.objectTypes ?? []).map((value) => ({ value, label: objectTypeLabel(value) }))
          ]}
          value={filter("objectType") ?? ""}
          onChange={(objectType) => setFilters({ objectType })}
          placeholder="Everything"
          searchPlaceholder="Search"
          aria-label="Filter by what it happened to"
        />
        <div className="col-span-2 flex items-center gap-2 xl:col-span-1">
          <Input
            type="date"
            className="min-w-0 px-2"
            value={filter("from") ?? ""}
            max={filter("to")}
            onChange={(event) => setFilters({ from: event.target.value })}
            aria-label="From"
          />
          <span className="text-sm text-muted-foreground">to</span>
          <Input
            type="date"
            className="min-w-0 px-2"
            value={filter("to") ?? ""}
            min={filter("from")}
            onChange={(event) => setFilters({ to: event.target.value })}
            aria-label="To"
          />
        </div>
      </div>

      {activeCount ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {about ? (
            <span>
              Everything about <Subject entry={about} names={names} />
            </span>
          ) : null}
          <Button variant="outline" size="sm" onClick={() => onlyFilter({})}>
            Clear filters
          </Button>
        </div>
      ) : null}

      {logs.isPending ? (
        <LoadingState label="Loading audit log…" />
      ) : logs.isError ? (
        <ErrorState description={errorMessage(logs.error)} onRetry={() => logs.refetch()} />
      ) : total === 0 ? (
        <EmptyState
          title={activeCount ? "Nothing matches these filters" : "Nothing has happened yet"}
          description={activeCount ? undefined : "Changes that members and staff make show up here."}
        />
      ) : (
        <>
          {groupByDay(logs.data.entries).map(({ day, entries }) => (
            <section key={day} aria-label={day}>
              <h2 className="mb-2 text-sm font-semibold">{day}</h2>
              <Card>
                <ul className="divide-y divide-border">
                  {entries.map((entry) => (
                    <li key={entry.id}>
                      <Line entry={entry} names={names} onOpen={() => setSelected(entry)} />
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {offset + 1} to {Math.min(offset + PAGE_SIZE, total)} of {total}
            </p>
            <Pagination
              page={page}
              pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))}
              onPageChange={setPage}
            />
          </div>
        </>
      )}

      <Drawer open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DrawerContent className="w-full sm:max-w-lg">
          {selected ? (
            <Details
              entry={selected}
              names={names}
              onShowAll={(objectId) => {
                onlyFilter({ objectId });
                setSelected(null);
              }}
            />
          ) : null}
        </DrawerContent>
      </Drawer>
    </Stack>
  );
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

function Sentence({ entry, names }: { entry: AuditLogEntry; names: Record<string, string> }) {
  return (
    <>
      <span className="font-semibold text-foreground">{whoDidIt(entry, names).name}</span>{" "}
      {describeEntry(entry, names).map((part, index) => (
        <span key={index} className={part.name ? "font-medium text-foreground" : undefined}>
          {part.text}
        </span>
      ))}
    </>
  );
}

/** Just the thing an entry is about. */
function Subject({ entry, names }: { entry: AuditLogEntry; names: Record<string, string> }) {
  const id = entry.objectId;
  return (
    <span className="font-medium text-foreground">
      {(id && names[id]) || `this ${objectTypeLabel(entry.objectType).toLowerCase()}`}
    </span>
  );
}

function Line({
  entry,
  names,
  onOpen
}: {
  entry: AuditLogEntry;
  names: Record<string, string>;
  onOpen: () => void;
}) {
  const who = whoDidIt(entry, names);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 px-5 py-2.5 text-left text-sm text-muted-foreground outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <PersonAvatar src={who.imageUrl} name={who.name} size="sm" />
      <span className="min-w-0 flex-1 break-words">
        <Sentence entry={entry} names={names} />
      </span>
      <time dateTime={entry.createdAt} className="shrink-0 tabular-nums">
        {new Date(entry.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
      </time>
    </button>
  );
}

function Details({
  entry,
  names,
  onShowAll
}: {
  entry: AuditLogEntry;
  names: Record<string, string>;
  onShowAll: (objectId: string) => void;
}) {
  const changes = changesIn(entry);
  const { objectId } = entry;

  return (
    <Stack gap="lg">
      <DrawerHeader>
        <DrawerTitle className="font-sans font-normal text-muted-foreground">
          <Sentence entry={entry} names={names} />
        </DrawerTitle>
        <DrawerDescription>{formatDateTime(entry.createdAt)}</DrawerDescription>
      </DrawerHeader>

      {entry.reason ? (
        <DescriptionList>
          <DescriptionItem term="Reason">{entry.reason}</DescriptionItem>
        </DescriptionList>
      ) : null}

      {changes.length > 0 ? (
        <dl className="divide-y divide-border border-y border-border text-sm">
          {changes.map(({ label, before, after }) => (
            <div key={label} className="py-3">
              <dt className="font-medium">{label}</dt>
              <dd className="mt-1 grid grid-cols-[4rem_1fr] gap-x-3 gap-y-1 text-muted-foreground">
                <span>Before</span>
                <span className="whitespace-pre-line break-words">{before}</span>
                <span>After</span>
                <span className="whitespace-pre-line break-words text-foreground">{after}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {objectId ? (
        <div>
          <Button variant="outline" size="sm" onClick={() => onShowAll(objectId)}>
            <span>
              Show everything about <Subject entry={entry} names={names} />
            </span>
          </Button>
        </div>
      ) : null}

      {Object.keys(entry.metadata).length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Raw data</summary>
          <pre className="mt-2 max-h-96 overflow-auto rounded bg-muted/40 p-3 text-xs">
            {JSON.stringify(entry.metadata, null, 2)}
          </pre>
        </details>
      ) : null}
    </Stack>
  );
}
