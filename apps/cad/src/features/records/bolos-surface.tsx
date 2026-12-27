import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Car, Contact, Pencil, Plus, Search, Siren } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  DescriptionItem,
  DescriptionList,
  ErrorState,
  Input,
  LoadingState,
  PanelToolbar,
  SegmentedControl,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useToast
} from "@open8/ui";
import type { BoloType } from "@open8/types";

import { api, type Bolo, type CadAccess } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { invalidateBolos } from "../../lib/query";
import { useDebounced } from "../../lib/use-debounced";
import { ActivityFeed } from "../workspace/activity-feed";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { PanelEmpty } from "../workspace/section";
import { useConfirm } from "../workspace/use-confirm";
import { useSurfaceTarget, useWorkspace } from "../workspace/workspace-context";
import { BoloForm } from "./bolo-form-dialog";
import { openCivilian } from "./civilians-surface";
import { openVehicle } from "./vehicles-surface";
import { CivilianPresenceBadge, VehiclePresenceBadge } from "./in-game-badge";

/** A BOLO's effective state, derived from the server flags. */
function effectiveStatus(bolo: Bolo): { label: string; variant: "destructive" | "warning" | "neutral" } {
  if (!bolo.active) return { label: "Inactive", variant: "neutral" };
  if (bolo.expired) return { label: "Expired", variant: "warning" };
  return { label: "Active", variant: "destructive" };
}

function SubjectIcon({ type }: { type: BoloType }) {
  return type === "person" ? <Contact aria-hidden className="size-4" /> : <Car aria-hidden className="size-4" />;
}

function subjectLabel(bolo: Bolo): string {
  return bolo.type === "person"
    ? bolo.subject.characterName ?? "Unknown person"
    : bolo.subject.vehiclePlate ?? "Unknown vehicle";
}

/** Live in-game presence for a BOLO's subject (complementary), by type. */
function BoloPresence({ bolo }: { bolo: Bolo }) {
  return bolo.type === "person" ? (
    <CivilianPresenceBadge robloxUserId={bolo.subject.ownerRobloxUserId} />
  ) : bolo.subject.vehiclePlate ? (
    <VehiclePresenceBadge plate={bolo.subject.vehiclePlate} />
  ) : null;
}

/**
 * The BOLO panel: active/all list with a subject search and a
 * person/vehicle filter, then a detail with the linked character/vehicle, live
 * in-game presence (complementary), the dates that bound it, its audit trail,
 * and deactivate/edit. Reading needs any CAD records capability; managing needs
 * `cad.bolos.manage`.
 */
type Workspace = ReturnType<typeof useWorkspace>;

/** Open a BOLO as a floating window (the popup model). Callable from anywhere. */
export function openBolo(ws: Workspace, access: CadAccess, boloId: string, title?: string | null) {
  ws.openFloat({
    dedupeKey: `bolo:${boloId}`,
    title: title ? `BOLO · ${title}` : "BOLO",
    icon: <Siren />,
    w: 520,
    h: 560,
    render: () => (
      <BoloDetail
        boloId={boloId}
        canManage={access.capabilities.canManageBolos}
        canViewActivity={access.capabilities.canReadRecords}
      />
    )
  });
}

/** The active BOLOs that touch a record, at the top of it: nobody should miss one. */
export function BoloAlerts({ bolos }: { bolos: Bolo[] }) {
  const ws = useWorkspace();
  return bolos.map((bolo) => (
    <Alert key={bolo.id} variant="destructive" icon={<Siren aria-hidden />}>
      <AlertTitle>
        <button
          type="button"
          onClick={() => openBolo(ws, ws.access, bolo.id, bolo.title)}
          className="text-left text-destructive underline-offset-2 hover:underline"
        >
          Active BOLO · {subjectLabel(bolo)}
        </button>
      </AlertTitle>
      <AlertDescription>
        {[bolo.title, bolo.reason].filter(Boolean).join(" · ")}
        {bolo.description ? <p className="whitespace-pre-wrap">{bolo.description}</p> : null}
      </AlertDescription>
    </Alert>
  ));
}

export function BolosSurface({ access }: SurfaceProps) {
  const ws = useWorkspace();
  const canManage = access.capabilities.canManageBolos;
  const [target, clearTarget] = useSurfaceTarget("bolos");

  useEffect(() => {
    if (target) {
      openBolo(ws, access, target);
      clearTarget();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, clearTarget]);

  return (
    <BolosList
      canManage={canManage}
      onSelect={(id, title) => openBolo(ws, access, id, title)}
    />
  );
}

function BolosList({
  canManage,
  onSelect
}: {
  canManage: boolean;
  onSelect: (id: string, title?: string) => void;
}) {
  const ws = useWorkspace();
  const [status, setStatus] = useState("active");
  const [type, setType] = useState<"all" | BoloType>("all");
  const [query, setQuery] = useState("");
  const search = useDebounced(query.trim().toLowerCase());

  const bolos = useQuery({
    queryKey: ["cad", "bolos", { status, type }],
    queryFn: () => api.listBolos({ status, type: type === "all" ? undefined : type }),
    placeholderData: keepPreviousData
  });

  // Title and subject are what a BOLO is looked up by — a plate called in over
  // the radio, or the name on a warrant.
  const filtered = useMemo(() => {
    const list = bolos.data ?? [];
    if (!search) return list;
    return list.filter((bolo) =>
      [bolo.title, bolo.reason, subjectLabel(bolo)]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(search))
    );
  }, [bolos.data, search]);

  return (
    <div className="flex h-full flex-col">
      <PanelHeaderSlot>
        <SegmentedControl
          className="p-0.5"
          value={status}
          onValueChange={(value) => value && setStatus(value)}
        >
          <SegmentedControlItem className="h-6 px-2 text-xs" value="active">
            Active
          </SegmentedControlItem>
          <SegmentedControlItem className="h-6 px-2 text-xs" value="all">
            All
          </SegmentedControlItem>
        </SegmentedControl>
        {canManage ? (
          <Button
            type="button"
            size="xs"
            onClick={() =>
              ws.openFloat({
                dedupeKey: "new-bolo",
                title: "New BOLO",
                icon: <Siren />,
                w: 520,
                h: 560,
                render: (ctl) => (
                  <BoloForm
                    onSaved={(bolo) => {
                      ctl.close();
                      onSelect(bolo.id, bolo.title);
                    }}
                    onCancel={ctl.close}
                  />
                )
              })
            }
          >
            <Plus aria-hidden />
            New BOLO
          </Button>
        ) : null}
      </PanelHeaderSlot>

      <PanelToolbar>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Armed and dangerous, ABC-123…"
            className="h-8 pl-8"
            aria-label="Search BOLOs"
          />
        </div>
        <Select value={type} onValueChange={(value) => value && setType(value as "all" | BoloType)}>
          <SelectTrigger className="h-8 w-[6.5rem] text-xs" aria-label="BOLO type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="person">People</SelectItem>
            <SelectItem value="vehicle">Vehicles</SelectItem>
          </SelectContent>
        </Select>
      </PanelToolbar>

      <div className="min-h-0 flex-1 overflow-auto">
        {bolos.isPending ? (
          <LoadingState label="Loading BOLOs…" />
        ) : bolos.isError ? (
          <ErrorState
            title="Couldn't load BOLOs"
            description={errorMessage(bolos.error)}
            onRetry={() => void bolos.refetch()}
          />
        ) : filtered.length === 0 ? (
          <PanelEmpty
            icon={<Siren aria-hidden />}
            title={search ? "No matching BOLOs" : status === "active" ? "No active BOLOs" : "No BOLOs"}
            description={
              search
                ? "No BOLO matches that title, reason or subject."
                : status === "active"
                  ? "Nothing is currently out on a person or vehicle."
                  : "This community hasn't filed any BOLOs yet."
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {filtered.map((bolo) => {
              const state = effectiveStatus(bolo);
              return (
                <li key={bolo.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(bolo.id, bolo.title)}
                    className="flex w-full items-start gap-3 px-3 py-2.5 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent [[data-density=compact]_&]:py-1.5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{bolo.title}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                        <SubjectIcon type={bolo.type} />
                        {subjectLabel(bolo)}
                      </span>
                    </span>
                    <BoloPresence bolo={bolo} />
                    <Badge variant={state.variant}>{state.label}</Badge>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function BoloDetail({
  boloId,
  canManage,
  canViewActivity
}: {
  boloId: string;
  canManage: boolean;
  canViewActivity: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const ws = useWorkspace();
  const openFloat = ws.openFloat;
  const { confirm, confirmDialog } = useConfirm();

  const detail = useQuery({
    queryKey: ["cad", "bolo", boloId],
    queryFn: () => api.getBolo(boloId)
  });

  const deactivate = useMutation({
    mutationFn: () => api.deactivateBolo(boloId),
    onSuccess: () => {
      invalidateBolos(queryClient);
      toast({ title: "BOLO deactivated", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const bolo = detail.data;

  return (
    <div className="flex h-full flex-col">
      {canManage && bolo ? (
        <div className="flex items-center gap-2 border-b border-border p-2">
          <div className="ml-auto flex gap-2">
            <Button
              variant="outline"
              size="xs"
              onClick={() =>
                openFloat({
                  dedupeKey: `edit-bolo:${boloId}`,
                  title: `Edit BOLO · ${bolo.title}`,
                  icon: <Pencil />,
                  w: 520,
                  h: 560,
                  render: (ctl) => (
                    <BoloForm
                      bolo={bolo}
                      onSaved={ctl.close}
                      onCancel={ctl.close}
                    />
                  )
                })
              }
            >
              <Pencil aria-hidden />
              Edit
            </Button>
            {bolo.active ? (
              <Button
                variant="outline"
                size="xs"
                loading={deactivate.isPending}
                onClick={() =>
                  confirm({
                    title: `Deactivate "${bolo.title}"?`,
                    description:
                      "Officers stop seeing this BOLO on the active list. It stays on record and in history.",
                    confirmLabel: "Deactivate",
                    destructive: true,
                    onConfirm: () => deactivate.mutateAsync().then(() => undefined)
                  })
                }
              >
                <Ban aria-hidden />
                Deactivate
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto">
        {detail.isPending ? (
          <LoadingState label="Loading BOLO…" />
        ) : detail.isError ? (
          <ErrorState
            title="Couldn't load BOLO"
            description={errorMessage(detail.error)}
            onRetry={() => void detail.refetch()}
          />
        ) : (
          <div className="space-y-4 p-4">
            <header className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Siren aria-hidden className="size-5 text-muted-foreground" />
                <h2 className="text-lg font-semibold">{detail.data.title}</h2>
                <Badge variant={effectiveStatus(detail.data).variant}>
                  {effectiveStatus(detail.data).label}
                </Badge>
                <BoloPresence bolo={detail.data} />
              </div>
              <button
                type="button"
                onClick={() =>
                  detail.data.type === "person"
                    ? detail.data.subject.characterId &&
                      openCivilian(
                        ws,
                        ws.access,
                        detail.data.subject.characterId,
                        detail.data.subject.characterName
                      )
                    : detail.data.subject.vehicleId &&
                      openVehicle(
                        ws,
                        ws.access,
                        detail.data.subject.vehicleId,
                        detail.data.subject.vehiclePlate
                      )
                }
                className="flex items-center gap-1.5 text-sm text-primary underline-offset-2 hover:underline disabled:text-muted-foreground disabled:no-underline"
                disabled={
                  detail.data.type === "person"
                    ? !detail.data.subject.characterId
                    : !detail.data.subject.vehicleId
                }
              >
                <SubjectIcon type={detail.data.type} />
                {subjectLabel(detail.data)}
              </button>
            </header>

            {detail.data.description ? (
              <p className="whitespace-pre-wrap text-sm">{detail.data.description}</p>
            ) : null}

            {/* The dates that bound a BOLO — when it went out, when it expires,
                and when it was pulled — which the panel used to drop entirely. */}
            <DescriptionList columns={2}>
              {detail.data.reason ? (
                <DescriptionItem term="Reason">{detail.data.reason}</DescriptionItem>
              ) : null}
              <DescriptionItem term="Filed">
                {new Date(detail.data.createdAt).toLocaleString()}
              </DescriptionItem>
              <DescriptionItem term="Expires">
                {detail.data.expiresAt ? (
                  new Date(detail.data.expiresAt).toLocaleString()
                ) : (
                  <span className="text-muted-foreground">No expiry</span>
                )}
              </DescriptionItem>
              {detail.data.deactivatedAt ? (
                <DescriptionItem term="Deactivated">
                  {new Date(detail.data.deactivatedAt).toLocaleString()}
                </DescriptionItem>
              ) : null}
            </DescriptionList>

            {/* Who filed it and who pulled it — the audit log is the only place
                those names exist, and a BOLO had no attribution anywhere. */}
            <ActivityFeed
              objectType="cad_bolo"
              objectId={boloId}
              canView={canViewActivity}
            />
          </div>
        )}
      </div>
      {confirmDialog}
    </div>
  );
}
