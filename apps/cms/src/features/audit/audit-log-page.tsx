import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ScrollText } from "lucide-react";
import {
  Badge,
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
  Field,
  FieldLabel,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
  Pagination,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@openten8/ui";
import { auditActionTypes, auditAreas, type AuditActionType, type AuditArea } from "@openten8/types";

import type { AuditLogEntry, AuditLogQuery } from "../../lib/api";
import { useAuditLogFilterOptions, useAuditLogs } from "../../lib/audit";
import { errorMessage } from "@openten8/api-client";
import { formatDateTime } from "../../lib/format";
import { usePageParam } from "../../lib/use-search-param";
import { MemberAvatar } from "../members/member-avatar";
import { useCommunityContext } from "../communities/community-layout";
import { auditAreaLabel, humanizeAction, humanizeObjectType } from "./audit-meta";

const PAGE_SIZE = 50;

/** Every filter is a query-string key, so a filtered log is a link you can send. */
const FILTER_KEYS = ["actorId", "area", "action", "objectType", "objectId", "from", "to"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

export function AuditLogPage() {
  const { community, viewer } = useCommunityContext();

  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = usePageParam();
  const [selected, setSelected] = useState<AuditLogEntry | null>(null);

  const filters = useMemo(() => {
    const next: Partial<Record<FilterKey, string>> = {};
    for (const key of FILTER_KEYS) {
      const value = searchParams.get(key);
      if (value) next[key] = value;
    }
    return next;
  }, [searchParams]);

  const offset = (page - 1) * PAGE_SIZE;

  const query: AuditLogQuery = useMemo(
    () => ({
      actorId: filters.actorId || undefined,
      area: (filters.area as AuditArea) || undefined,
      action: (filters.action as AuditActionType) || undefined,
      objectType: filters.objectType || undefined,
      objectId: filters.objectId || undefined,
      from: filters.from || undefined,
      to: filters.to || undefined,
      limit: PAGE_SIZE,
      offset
    }),
    [filters, offset]
  );

  const logs = useAuditLogs(query, { enabled: viewer.canReadAudit });
  const options = useAuditLogFilterOptions({ enabled: viewer.canReadAudit });

  function setFilter(key: FilterKey, value: string) {
    setSearchParams((previous: URLSearchParams) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      // Any filter change invalidates the page you were on.
      next.delete("page");
      return next;
    });
  }

  function clearFilters() {
    setSearchParams((previous: URLSearchParams) => {
      const next = new URLSearchParams(previous);
      for (const key of FILTER_KEYS) next.delete(key);
      next.delete("page");
      return next;
    });
  }

  const hasFilters = FILTER_KEYS.some((key) => Boolean(filters[key]));

  if (!viewer.canReadAudit) {
    return (
      <Stack gap="lg">
        <PageHeader eyebrow={community.name} title="Audit log" description="Review staff and system activity." />
        <Forbidden
          requiredPermission="cms.audit.read"
          description="You don't have permission to view this community's audit log."
        />
      </Stack>
    );
  }

  const total = logs.data?.total ?? 0;
  const showingFrom = total === 0 ? 0 : offset + 1;
  const showingTo = Math.min(offset + PAGE_SIZE, total);

  const areaOptions = [
    { value: "", label: "All areas" },
    ...auditAreas.map((area) => ({ value: area, label: auditAreaLabel[area] }))
  ];
  const actionOptions = [
    { value: "", label: "All actions" },
    ...auditActionTypes.map((action) => ({ value: action, label: humanizeAction(action) }))
  ];
  const actorOptions = [
    { value: "", label: "All actors" },
    ...(options.data?.actors ?? []).map((actor) => ({
      value: actor.id,
      label: actor.displayName,
      iconUrl: actor.imageUrl
    }))
  ];
  const objectTypeOptions = [
    { value: "", label: "All object types" },
    ...(options.data?.objectTypes ?? []).map((type) => ({
      value: type,
      label: humanizeObjectType(type)
    }))
  ];

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Audit log"
        description="Review staff and system activity across the community."
      />

      <Card className="p-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field>
            <FieldLabel>Area</FieldLabel>
            <Combobox
              options={areaOptions}
              value={filters.area ?? ""}
              onChange={(value) => setFilter("area", value)}
              placeholder="All areas"
              searchPlaceholder="Search areas"
              aria-label="Filter by area"
            />
          </Field>

          <Field>
            <FieldLabel>Action</FieldLabel>
            <Combobox
              options={actionOptions}
              value={filters.action ?? ""}
              onChange={(value) => setFilter("action", value)}
              placeholder="All actions"
              searchPlaceholder="Search actions"
              aria-label="Filter by action"
            />
          </Field>

          <Field>
            <FieldLabel>Actor</FieldLabel>
            <Combobox
              options={actorOptions}
              value={filters.actorId ?? ""}
              onChange={(value) => setFilter("actorId", value)}
              placeholder={options.isPending ? "Loading actors…" : "All actors"}
              searchPlaceholder="Search actors"
              emptyText="No actors"
              aria-label="Filter by actor"
            />
          </Field>

          <Field>
            <FieldLabel>Object type</FieldLabel>
            <Combobox
              options={objectTypeOptions}
              value={filters.objectType ?? ""}
              onChange={(value) => setFilter("objectType", value)}
              placeholder={options.isPending ? "Loading…" : "All object types"}
              searchPlaceholder="Search object types"
              emptyText="No object types"
              aria-label="Filter by object type"
            />
          </Field>

          <Field>
            <FieldLabel>From</FieldLabel>
            <Input
              type="date"
              value={filters.from ?? ""}
              max={filters.to || undefined}
              onChange={(event) => setFilter("from", event.target.value)}
              aria-label="From date"
            />
          </Field>

          <Field>
            <FieldLabel>To</FieldLabel>
            <Input
              type="date"
              value={filters.to ?? ""}
              min={filters.from || undefined}
              onChange={(event) => setFilter("to", event.target.value)}
              aria-label="To date"
            />
          </Field>
        </div>

        {hasFilters ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            {/* A deep link lands here with an object filter and no other sign of
                it — the id isn't in any of the fields above. Say so. */}
            {filters.objectId ? (
              <p className="text-sm text-muted-foreground">
                Showing one object's history:{" "}
                <span className="break-all font-mono text-xs text-foreground">{filters.objectId}</span>
              </p>
            ) : (
              <span />
            )}
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          </div>
        ) : null}
      </Card>

      {logs.isPending ? (
        <LoadingState label="Loading audit log…" />
      ) : logs.isError ? (
        <ErrorState description={errorMessage(logs.error)} onRetry={() => logs.refetch()} />
      ) : total === 0 ? (
        <EmptyState
          icon={<ScrollText aria-hidden />}
          title={hasFilters ? "No events match your filters" : "No activity yet"}
          description={
            hasFilters
              ? "Try a different actor, action, area, or date range."
              : "Staff and system activity will appear here as it happens."
          }
        />
      ) : (
        <Stack gap="sm">
          <Card className="overflow-hidden p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Object</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.data.entries.map((entry) => (
                  /*
                    The row opens the detail drawer, so it has to be reachable the
                    way a button is: focusable, and openable with Enter or Space.
                    It was mouse-only.
                  */
                  <TableRow
                    key={entry.id}
                    interactive
                    role="button"
                    tabIndex={0}
                    aria-label={`Details for ${humanizeAction(entry.action)}`}
                    onClick={() => setSelected(entry)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelected(entry);
                      }
                    }}
                    className="outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {formatDateTime(entry.createdAt)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {entry.actor ? (
                        <span className="flex min-w-0 items-center gap-2">
                          <MemberAvatar
                            account={entry.actor}
                            name={entry.actor.displayName}
                            size="sm"
                          />
                          <span className="truncate">{entry.actor.displayName}</span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">System</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        <Badge variant="neutral">{auditAreaLabel[entry.area]}</Badge>
                        <span className="text-sm text-foreground">{humanizeAction(entry.action)}</span>
                      </span>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {humanizeObjectType(entry.objectType)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Showing {showingFrom}–{showingTo} of {total}
            </p>
            <Pagination
              page={page}
              pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))}
              onPageChange={setPage}
            />
          </div>
        </Stack>
      )}

      <AuditDetailDrawer
        entry={selected}
        onClose={() => setSelected(null)}
        onFilterObject={(objectId) => setFilter("objectId", objectId)}
      />
    </Stack>
  );
}

function AuditDetailDrawer({
  entry,
  onClose,
  onFilterObject
}: {
  entry: AuditLogEntry | null;
  onClose: () => void;
  /** Narrow the log to everything that touched this object. */
  onFilterObject: (objectId: string) => void;
}) {
  const hasMetadata = entry ? Object.keys(entry.metadata).length > 0 : false;

  return (
    <Drawer open={entry !== null} onOpenChange={(open) => !open && onClose()}>
      <DrawerContent className="w-full sm:max-w-lg">
        {entry ? (
          <Stack gap="lg">
            <DrawerHeader>
              <DrawerTitle>{humanizeAction(entry.action)}</DrawerTitle>
              <DrawerDescription>{formatDateTime(entry.createdAt)}</DrawerDescription>
            </DrawerHeader>

            <DescriptionList columns={2}>
              <DescriptionItem term="Area">
                <Badge variant="neutral">{auditAreaLabel[entry.area]}</Badge>
              </DescriptionItem>
              <DescriptionItem term="Actor">
                {entry.actor ? (
                  <span className="flex min-w-0 items-center gap-2">
                    <MemberAvatar account={entry.actor} name={entry.actor.displayName} size="sm" />
                    <span className="min-w-0">
                      <span className="block truncate">{entry.actor.displayName}</span>
                      {entry.actor.robloxUsername ? (
                        <span className="block truncate text-xs text-muted-foreground">
                          @{entry.actor.robloxUsername}
                        </span>
                      ) : null}
                    </span>
                  </span>
                ) : (
                  <span className="text-muted-foreground">System</span>
                )}
              </DescriptionItem>
              <DescriptionItem term="Object type">{humanizeObjectType(entry.objectType)}</DescriptionItem>
              <DescriptionItem term="Object ID">
                {entry.objectId ? (
                  /*
                    The id was dead text, even though the query behind this page
                    takes an `objectId`. Clicking it now filters the log down to
                    that one object's whole history.
                  */
                  <button
                    type="button"
                    onClick={() => {
                      onFilterObject(entry.objectId as string);
                      onClose();
                    }}
                    className="break-all rounded-sm text-left font-mono text-xs text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {entry.objectId}
                  </button>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </DescriptionItem>
              {entry.reason ? (
                <DescriptionItem term="Reason" className="sm:col-span-2">
                  {entry.reason}
                </DescriptionItem>
              ) : null}
            </DescriptionList>

            <div>
              <p className="mb-1.5 text-label">
                Details
              </p>
              {hasMetadata ? (
                <pre className="max-h-80 overflow-auto rounded-md border border-border bg-muted/40 p-3 text-xs">
                  {JSON.stringify(entry.metadata, null, 2)}
                </pre>
              ) : (
                <p className="text-sm text-muted-foreground">No additional details recorded.</p>
              )}
            </div>
          </Stack>
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}

