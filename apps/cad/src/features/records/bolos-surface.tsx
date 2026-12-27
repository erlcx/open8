import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import {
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
import { formatDateTime } from "../../lib/dates";
import { DetailHeader, PanelEmpty, PanelRow, TextLink } from "../workspace/section";
import { useConfirm } from "../workspace/use-confirm";
import { useSurfaceTarget, useWorkspace } from "../workspace/workspace-context";
import { BoloForm } from "./bolo-form-dialog";
import { openCivilian } from "./civilians-surface";
import { openVehicle } from "./vehicles-surface";
import { CivilianPresence, VehiclePresence } from "./in-game-badge";
import { DangerBadge, DangerNotice } from "./shared";

/** Whether officers should still act on it. Anything else is history. */
function BoloStatus({ bolo }: { bolo: Bolo }) {
  if (bolo.active && !bolo.expired) return <DangerBadge>BOLO</DangerBadge>;
  return (
    <span className="shrink-0 text-sm text-muted-foreground">
      {bolo.active ? "Expired" : "Called off"}
    </span>
  );
}

function subjectLabel(bolo: Bolo): string {
  return bolo.type === "person"
    ? bolo.subject.characterName ?? "Unknown person"
    : bolo.subject.vehiclePlate ?? "Unknown vehicle";
}

/** Whether the person or vehicle is in the game right now. */
function BoloPresence({ bolo }: { bolo: Bolo }) {
  return bolo.type === "person" ? (
    <CivilianPresence robloxUserId={bolo.subject.ownerRobloxUserId} />
  ) : bolo.subject.vehiclePlate ? (
    <VehiclePresence plate={bolo.subject.vehiclePlate} />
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
    title: title ? `BOLO: ${title}` : "BOLO",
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
    <DangerNotice
      key={bolo.id}
      title={`BOLO. ${bolo.title}`}
      onOpen={() => openBolo(ws, ws.access, bolo.id, bolo.title)}
    >
      <p>{[subjectLabel(bolo), bolo.reason].filter(Boolean).join(". ")}</p>
      {bolo.description ? <p className="whitespace-pre-wrap">{bolo.description}</p> : null}
    </DangerNotice>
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
          <SegmentedControlItem className="h-7 px-2.5" value="active">
            Active
          </SegmentedControlItem>
          <SegmentedControlItem className="h-7 px-2.5" value="all">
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
            placeholder="Red BMW, XFL809"
            className="h-8 pl-8"
            aria-label="Search BOLOs"
          />
        </div>
        <Select value={type} onValueChange={(value) => value && setType(value as "all" | BoloType)}>
          <SelectTrigger className="h-8 w-32 shrink-0" aria-label="BOLO type">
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
            title={search ? "No matching BOLOs" : status === "active" ? "No active BOLOs" : "No BOLOs"}
            description={
              search
                ? "Try a plate, a name or part of the title."
                : status === "active"
                  ? "Nobody is being looked for right now."
                  : undefined
            }
          />
        ) : (
          <ul>
            {filtered.map((bolo) => (
              <li key={bolo.id}>
                <PanelRow onClick={() => onSelect(bolo.id, bolo.title)}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{bolo.title}</span>
                    <span className="block truncate text-muted-foreground">
                      {[subjectLabel(bolo), bolo.reason].filter(Boolean).join(", ")}
                    </span>
                  </span>
                  <BoloPresence bolo={bolo} />
                  <BoloStatus bolo={bolo} />
                </PanelRow>
              </li>
            ))}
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
      toast({ title: "BOLO called off", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const bolo = detail.data;
  const { characterId, characterName, vehicleId, vehiclePlate } = bolo?.subject ?? {};
  const openSubject =
    bolo?.type === "person"
      ? characterId
        ? () => openCivilian(ws, ws.access, characterId, characterName)
        : undefined
      : vehicleId
        ? () => openVehicle(ws, ws.access, vehicleId, vehiclePlate)
        : undefined;

  const openEdit = () =>
    openFloat({
      dedupeKey: `edit-bolo:${boloId}`,
      title: "Edit BOLO",
      w: 520,
      h: 560,
      render: (ctl) => <BoloForm bolo={bolo} onSaved={ctl.close} onCancel={ctl.close} />
    });

  return (
    <div className="flex h-full flex-col">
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
            <DetailHeader
              title={detail.data.title}
              meta={
                <TextLink onClick={openSubject} disabled={!openSubject} className="disabled:no-underline">
                  {subjectLabel(detail.data)}
                </TextLink>
              }
              actions={
                canManage ? (
                  <>
                    <Button variant="outline" size="sm" onClick={openEdit}>
                      Edit
                    </Button>
                    {detail.data.active ? (
                      <Button
                        variant="outline"
                        size="sm"
                        loading={deactivate.isPending}
                        onClick={() =>
                          confirm({
                            title: `Call off "${detail.data.title}"?`,
                            description:
                              "Officers no longer see it on this person or vehicle. It stays in the history.",
                            confirmLabel: "Call off BOLO",
                            destructive: true,
                            onConfirm: () => deactivate.mutateAsync().then(() => undefined)
                          })
                        }
                      >
                        Call off
                      </Button>
                    ) : null}
                  </>
                ) : null
              }
            />

            <div className="flex flex-wrap items-center gap-4">
              <BoloStatus bolo={detail.data} />
              <BoloPresence bolo={detail.data} />
            </div>

            {detail.data.description ? (
              <p className="whitespace-pre-wrap text-sm">{detail.data.description}</p>
            ) : null}

            <DescriptionList columns={2}>
              {detail.data.reason ? (
                <DescriptionItem term="Reason">{detail.data.reason}</DescriptionItem>
              ) : null}
              <DescriptionItem term="Filed">{formatDateTime(detail.data.createdAt)}</DescriptionItem>
              <DescriptionItem term="Expires">
                {detail.data.expiresAt ? formatDateTime(detail.data.expiresAt) : "Never"}
              </DescriptionItem>
              {detail.data.deactivatedAt ? (
                <DescriptionItem term="Called off">
                  {formatDateTime(detail.data.deactivatedAt)}
                </DescriptionItem>
              ) : null}
            </DescriptionList>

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
