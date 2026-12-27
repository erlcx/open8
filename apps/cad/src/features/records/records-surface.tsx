import { useEffect, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Contact, Fingerprint, Gavel, Pencil, Plus, ReceiptText, Search } from "lucide-react";
import {
  Button,
  ErrorState,
  Input,
  LoadingState,
  PanelToolbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useToast
} from "@open8/ui";
import { citationStatuses, warrantStatuses } from "@open8/types";

import { api, type CadAccess, type CadCapabilities, type LeoRecordType } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { useDebounced } from "../../lib/use-debounced";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { PanelEmpty } from "../workspace/section";
import { useSurfaceTarget, useWorkspace } from "../workspace/workspace-context";
import { RecordForm } from "./record-form-dialog";
import { FieldGrid } from "./field-grid";
import { RecordStatusBadge, recordStatusLabel } from "./shared";
import { CivilianPresenceBadge } from "./in-game-badge";
import { openCivilian } from "./civilians-surface";

/** Per-record-type configuration for the shared LEO records surface. */
export interface RecordTypeConfig {
  surfaceKey: string;
  recordType: LeoRecordType;
  noun: string;
  pluralNoun: string;
  icon: ReactNode;
  capability: (caps: CadCapabilities) => boolean;
  /** Lifecycle statuses (empty ⇒ no status, e.g. arrests). */
  statuses: readonly string[];
  /** Allowed forward transitions: current status → permitted next statuses. */
  transitions: Record<string, string[]>;
}

export const recordTypeConfigs: Record<"warrants" | "citations" | "arrests", RecordTypeConfig> = {
  warrants: {
    surfaceKey: "warrants",
    recordType: "warrant",
    noun: "Warrant",
    pluralNoun: "Warrants",
    icon: <Gavel />,
    capability: (caps) => caps.canManageWarrants,
    statuses: warrantStatuses,
    transitions: { active: ["served", "expired", "voided"] }
  },
  citations: {
    surfaceKey: "citations",
    recordType: "citation",
    noun: "Citation",
    pluralNoun: "Citations",
    icon: <ReceiptText />,
    capability: (caps) => caps.canManageCitations,
    statuses: citationStatuses,
    transitions: { issued: ["paid", "voided"] }
  },
  arrests: {
    surfaceKey: "arrests",
    recordType: "arrest",
    noun: "Arrest record",
    pluralNoun: "Arrest records",
    icon: <Fingerprint />,
    capability: (caps) => caps.canManageArrests,
    statuses: [],
    transitions: {}
  }
};

type Workspace = ReturnType<typeof useWorkspace>;

/** Open a LEO record (warrant/citation/arrest) as a floating window. Callable
 *  from anywhere (MDT, history, cross-links) without mounting the surface. */
export function openRecordDetail(
  ws: Workspace,
  access: CadAccess,
  recordType: LeoRecordType,
  recordId: string,
  subjectName?: string | null
) {
  const config = Object.values(recordTypeConfigs).find((entry) => entry.recordType === recordType);
  if (!config) return;
  ws.openFloat({
    dedupeKey: `${recordType}:${recordId}`,
    title: subjectName ? `${config.noun} · ${subjectName}` : config.noun,
    icon: config.icon,
    w: 560,
    h: 560,
    render: () => (
      <RecordDetail
        config={config}
        recordId={recordId}
        canManage={config.capability(access.capabilities)}
      />
    )
  });
}

/**
 * Open a "new record against this person" form as a floating window — the officer
 * flow: issue a citation, log an arrest, or file a warrant straight from a civilian
 * profile or search result, with the subject pre-scoped. Fetches the record type's
 * field schema on open. Callable from anywhere without mounting the records panel.
 */
export function openIssueRecord(
  ws: Workspace,
  recordType: LeoRecordType,
  character: { id: string; displayName: string }
) {
  const config = Object.values(recordTypeConfigs).find((entry) => entry.recordType === recordType);
  if (!config) return;
  ws.openFloat({
    dedupeKey: `new-${recordType}:${character.id}`,
    title: `New ${config.noun.toLowerCase()} · ${character.displayName}`,
    icon: config.icon,
    w: 540,
    h: 560,
    render: (ctl) => (
      <IssueRecordForm config={config} character={character} onDone={ctl.close} />
    )
  });
}

/** Fetches the record type's field schema, then the create form scoped to the subject. */
function IssueRecordForm({
  config,
  character,
  onDone
}: {
  config: RecordTypeConfig;
  character: { id: string; displayName: string };
  onDone: () => void;
}) {
  const schema = useQuery({
    queryKey: ["cad", "records", config.recordType, "schema"],
    queryFn: () => api.listRecords(config.recordType, {})
  });

  if (schema.isPending) return <LoadingState label="Loading form…" />;
  if (schema.isError) {
    return (
      <ErrorState
        title="Couldn't open form"
        description={errorMessage(schema.error)}
        onRetry={() => void schema.refetch()}
      />
    );
  }
  return (
    <RecordForm
      recordType={config.recordType}
      noun={config.noun}
      fields={schema.data.fields}
      lockedCharacter={character}
      onSaved={onDone}
      onCancel={onDone}
    />
  );
}

/**
 * Build the panel surface for one LEO record type (warrant / citation / arrest)
 * over the shared civilian-records model. A community-wide list with a
 * status filter + name search, then a detail with the configured fields, the
 * subject character, officer/date attribution, and the lifecycle status actions.
 * Creating a record applies penal-code lookup auto-fill as editable values.
 */
export function makeRecordsSurface(config: RecordTypeConfig) {
  function RecordsSurface({ access }: SurfaceProps) {
    const ws = useWorkspace();
    const canManage = config.capability(access.capabilities);
    const [target, clearTarget] = useSurfaceTarget(config.surfaceKey);

    const openRecord = (recordId: string) =>
      ws.openFloat({
        dedupeKey: `${config.recordType}:${recordId}`,
        title: config.noun,
        icon: config.icon,
        w: 560,
        h: 560,
        render: () => (
          <RecordDetail config={config} recordId={recordId} canManage={canManage} />
        )
      });

    // Open a specific record when launched from MDT search / another panel.
    useEffect(() => {
      if (target) {
        openRecord(target);
        clearTarget();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [target, clearTarget]);

    return (
      <RecordsList config={config} canManage={canManage} onSelect={openRecord} />
    );
  }

  return RecordsSurface;
}

function RecordsList({
  config,
  canManage,
  onSelect
}: {
  config: RecordTypeConfig;
  canManage: boolean;
  onSelect: (id: string) => void;
}) {
  const ws = useWorkspace();
  const [query, setQuery] = useState("");
  const search = useDebounced(query.trim());
  const [status, setStatus] = useState("all");

  const results = useQuery({
    queryKey: ["cad", "records", config.recordType, { search, status }],
    queryFn: () =>
      api.listRecords(config.recordType, {
        search: search || undefined,
        status: status === "all" ? undefined : status
      }),
    // Holds the current list while the next search resolves instead of flashing
    // a full-panel spinner on every keystroke.
    placeholderData: keepPreviousData
  });

  return (
    <div className="flex h-full flex-col">
      <PanelHeaderSlot>
        {canManage ? (
          <Button
            type="button"
            size="xs"
            onClick={() =>
              ws.openFloat({
                dedupeKey: `new-${config.recordType}`,
                title: `New ${config.noun.toLowerCase()}`,
                icon: config.icon,
                w: 540,
                h: 560,
                render: (ctl) => (
                  <RecordForm
                    recordType={config.recordType}
                    noun={config.noun}
                    fields={results.data?.fields ?? []}
                    onSaved={(record) => {
                      ctl.close();
                      onSelect(record.id);
                    }}
                    onCancel={ctl.close}
                  />
                )
              })
            }
          >
            <Plus aria-hidden />
            New
          </Button>
        ) : null}
      </PanelHeaderSlot>

      <PanelToolbar>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="John Doe, Maria Alvarez…"
            className="h-8 pl-8"
            aria-label={`Search ${config.pluralNoun.toLowerCase()}`}
          />
        </div>
        {config.statuses.length > 0 ? (
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-8 w-28 text-xs" aria-label={`${config.noun} status`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              {config.statuses.map((value) => (
                <SelectItem key={value} value={value}>
                  {recordStatusLabel(value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </PanelToolbar>

      <div className="min-h-0 flex-1 overflow-auto">
        {results.isPending ? (
          <LoadingState label={`Loading ${config.pluralNoun.toLowerCase()}…`} />
        ) : results.isError ? (
          <ErrorState
            title={`Couldn't load ${config.pluralNoun.toLowerCase()}`}
            description={errorMessage(results.error)}
            onRetry={() => void results.refetch()}
          />
        ) : results.data.records.length === 0 ? (
          <PanelEmpty
            icon={config.icon}
            title={search ? `No matching ${config.pluralNoun.toLowerCase()}` : `No ${config.pluralNoun.toLowerCase()}`}
            description={
              search
                ? "No record matches that subject name."
                : `${config.pluralNoun} filed in this community show up here.`
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {results.data.records.map((record) => (
              <li key={record.id}>
                <button
                  type="button"
                  onClick={() => onSelect(record.id)}
                  className="flex w-full items-start gap-3 px-3 py-2.5 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent [[data-density=compact]_&]:py-1.5"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{record.character.displayName}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {new Date(record.occurredAt).toLocaleString()}
                      {record.issuedByName ? ` · ${record.issuedByName}` : ""}
                    </span>
                  </span>
                  <CivilianPresenceBadge robloxUserId={record.owner.robloxUserId} />
                  <RecordStatusBadge status={record.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

    </div>
  );
}

function RecordDetail({
  config,
  recordId,
  canManage
}: {
  config: RecordTypeConfig;
  recordId: string;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const ws = useWorkspace();
  const openFloat = ws.openFloat;

  const detail = useQuery({
    queryKey: ["cad", "record", config.recordType, recordId],
    queryFn: () => api.getRecord(config.recordType, recordId)
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["cad", "record", config.recordType, recordId] });
    void queryClient.invalidateQueries({ queryKey: ["cad", "records", config.recordType] });
    void queryClient.invalidateQueries({ queryKey: ["cad", "civilian"] });
    void queryClient.invalidateQueries({ queryKey: ["cad", "activity"] });
  };

  const setStatus = useMutation({
    mutationFn: (status: string) => api.setRecordStatus(config.recordType, recordId, status),
    onSuccess: () => {
      invalidate();
      toast({ title: `${config.noun} updated`, variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const record = detail.data?.record;
  const transitions = record?.status ? config.transitions[record.status] ?? [] : [];

  return (
    <div className="flex h-full flex-col">
      {canManage && record ? (
        <div className="flex items-center gap-2 border-b border-border p-2">
          <Button
            variant="outline"
            size="xs"
            className="ml-auto"
            onClick={() =>
              openFloat({
                dedupeKey: `edit-${config.recordType}:${recordId}`,
                title: `Edit ${config.noun.toLowerCase()} · ${record.character.displayName}`,
                icon: <Pencil />,
                w: 540,
                h: 560,
                render: (ctl) => (
                  <RecordForm
                    recordType={config.recordType}
                    noun={config.noun}
                    fields={detail.data!.fields}
                    record={record}
                    onSaved={() => {
                      ctl.close();
                      void detail.refetch();
                    }}
                    onCancel={ctl.close}
                  />
                )
              })
            }
          >
            <Pencil aria-hidden />
            Edit
          </Button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto">
        {detail.isPending ? (
          <LoadingState label={`Loading ${config.noun.toLowerCase()}…`} />
        ) : detail.isError ? (
          <ErrorState
            title={`Couldn't load ${config.noun.toLowerCase()}`}
            description={errorMessage(detail.error)}
            onRetry={() => void detail.refetch()}
          />
        ) : (
          <div className="space-y-5 p-4">
            <header className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="[&_svg]:size-5 text-muted-foreground">{config.icon}</span>
                <h2 className="text-lg font-semibold">{config.noun}</h2>
                <RecordStatusBadge status={detail.data.record.status} />
              </div>
              <button
                type="button"
                onClick={() =>
                  openCivilian(
                    ws,
                    ws.access,
                    detail.data.record.character.id,
                    detail.data.record.character.displayName
                  )
                }
                className="flex items-center gap-1.5 text-sm text-primary underline-offset-2 hover:underline"
              >
                <Contact aria-hidden className="size-4" />
                {detail.data.record.character.displayName}
              </button>
              <p className="text-sm text-muted-foreground">
                {new Date(detail.data.record.occurredAt).toLocaleString()}
                {detail.data.record.issuedByName ? ` · by ${detail.data.record.issuedByName}` : ""}
              </p>
            </header>

            {canManage && transitions.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {transitions.map((status) => (
                  <Button
                    key={status}
                    size="sm"
                    variant="outline"
                    loading={setStatus.isPending && setStatus.variables === status}
                    onClick={() => setStatus.mutate(status)}
                  >
                    Mark {recordStatusLabel(status).toLowerCase()}
                  </Button>
                ))}
              </div>
            ) : null}

            <FieldGrid fields={detail.data.fields} values={detail.data.record.values} />
          </div>
        )}
      </div>
    </div>
  );
}
