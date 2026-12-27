import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Trash2 } from "lucide-react";
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  IconButton,
  Input,
  LoadingState,
  PanelToolbar,
  Textarea,
  useToast
} from "@open8/ui";

import { api, type CadAccess, type VehicleDetail as VehicleDetailData } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { useDebounced } from "../../lib/use-debounced";
import { ActivityFeed } from "../workspace/activity-feed";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { formatDateTime } from "../../lib/dates";
import {
  DetailHeader,
  PanelEmpty,
  PanelRow,
  SectionEmpty,
  SectionHeading,
  TextLink
} from "../workspace/section";
import { useConfirm } from "../workspace/use-confirm";
import { useSurfaceTarget, useWorkspace } from "../workspace/workspace-context";
import { VehicleForm } from "./vehicle-form-dialog";
import { BoloAlerts } from "./bolos-surface";
import { openCivilian } from "./civilians-surface";
import { FieldGrid } from "./field-grid";
import { VehiclePresence } from "./in-game-badge";
import { DangerBadge, DangerNotice } from "./shared";

/**
 * The vehicle registry panel: search by plate / owner, then a detail with the
 * owner-configured fields, live in-game spawn status (complementary), and the
 * law-enforcement state — flags and officer notes. Staff with `cad.vehicles.manage`
 * can register / edit, raise / clear flags, and add / remove notes.
 */
type Workspace = ReturnType<typeof useWorkspace>;

/** Open a vehicle record as a floating window (the popup model). Callable from
 *  anywhere (MDT, history, cross-links) without mounting the surface. */
export function openVehicle(
  ws: Workspace,
  access: CadAccess,
  vehicleId: string,
  plate?: string | null
) {
  ws.openFloat({
    dedupeKey: `vehicle:${vehicleId}`,
    title: plate ? `Vehicle ${plate}` : "Vehicle",
    w: 560,
    h: 600,
    render: () => (
      <VehicleDetail
        vehicleId={vehicleId}
        canManage={access.capabilities.canManageVehicles}
        canViewActivity={access.capabilities.canReadRecords}
      />
    )
  });
}

export function VehiclesSurface({ access }: SurfaceProps) {
  const ws = useWorkspace();
  const canManage = access.capabilities.canManageVehicles;
  const [target, clearTarget] = useSurfaceTarget("vehicles");

  // Open a specific vehicle when launched from another mounted panel.
  useEffect(() => {
    if (target) {
      openVehicle(ws, access, target);
      clearTarget();
    }
  }, [target, clearTarget, ws, access]);

  return (
    <VehicleSearch
      canManage={canManage}
      onSelect={(id, plate) => openVehicle(ws, access, id, plate)}
    />
  );
}

function VehicleSearch({
  canManage,
  onSelect
}: {
  canManage: boolean;
  onSelect: (id: string, plate?: string) => void;
}) {
  const ws = useWorkspace();
  const [plate, setPlate] = useState("");
  const [owner, setOwner] = useState("");
  // Plates are stored uppercase and the field renders uppercase, so the query has
  // to match: searching "abc123" for a plate shown as ABC123 found nothing.
  const plateQuery = useDebounced(plate.trim().toUpperCase());
  const ownerQuery = useDebounced(owner.trim());
  const params = useMemo(
    () => ({ plate: plateQuery || undefined, owner: ownerQuery || undefined }),
    [plateQuery, ownerQuery]
  );

  const results = useQuery({
    queryKey: ["cad", "vehicles", params],
    queryFn: () => api.searchVehicles(params),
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
                dedupeKey: "new-vehicle",
                title: "Register vehicle",
                w: 540,
                h: 560,
                render: (ctl) => (
                  <VehicleForm
                    fields={results.data?.fields ?? []}
                    onSaved={(vehicle) => {
                      ctl.close();
                      onSelect(vehicle.id, vehicle.plate);
                    }}
                    onCancel={ctl.close}
                  />
                )
              })
            }
          >
            Register vehicle
          </Button>
        ) : null}
      </PanelHeaderSlot>

      <PanelToolbar>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={plate}
            onChange={(event) => setPlate(event.target.value)}
            placeholder="XFL809"
            className="h-8 pl-8 text-callsign [text-transform:uppercase] placeholder:font-normal"
            aria-label="Search by plate"
          />
        </div>
        <Input
          value={owner}
          onChange={(event) => setOwner(event.target.value)}
          placeholder="Maria Alvarez"
          className="h-8 min-w-0 flex-1"
          aria-label="Search by owner"
        />
      </PanelToolbar>

      <div className="min-h-0 flex-1 overflow-auto">
        {results.isPending ? (
          <LoadingState label="Searching vehicles…" />
        ) : results.isError ? (
          <ErrorState
            title="Couldn't load vehicles"
            description={errorMessage(results.error)}
            onRetry={() => void results.refetch()}
          />
        ) : results.data.vehicles.length === 0 ? (
          <PanelEmpty
            title={params.plate || params.owner ? "No matching vehicles" : "No vehicles registered"}
            description={
              params.plate || params.owner
                ? "Try part of the plate, or the owner's name."
                : "Vehicles show up here once they're registered."
            }
          />
        ) : (
          <ul>
            {results.data.vehicles.map((vehicle) => (
              <li key={vehicle.id}>
                <ContextMenu>
                  <ContextMenuTrigger asChild>
                    <PanelRow onClick={() => onSelect(vehicle.id, vehicle.plate)}>
                      <span className="w-20 shrink-0 text-callsign">{vehicle.plate}</span>
                      <span className="min-w-0 flex-1 truncate">{vehicle.character.displayName}</span>
                      <VehiclePresence plate={vehicle.plate} />
                      {vehicle.activeFlags > 0 ? (
                        <DangerBadge>
                          {vehicle.activeFlags === 1 ? "Flagged" : `${vehicle.activeFlags} flags`}
                        </DangerBadge>
                      ) : null}
                    </PanelRow>
                  </ContextMenuTrigger>
                  <ContextMenuContent className="min-w-[11rem]">
                    <ContextMenuItem onSelect={() => onSelect(vehicle.id, vehicle.plate)}>
                      Open vehicle
                    </ContextMenuItem>
                    <ContextMenuItem
                      onSelect={() =>
                        openCivilian(
                          ws,
                          ws.access,
                          vehicle.character.id,
                          vehicle.character.displayName
                        )
                      }
                    >
                      Open owner
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => void navigator.clipboard?.writeText(vehicle.plate)}>
                      Copy plate
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              </li>
            ))}
          </ul>
        )}
      </div>

    </div>
  );
}

function VehicleDetail({
  vehicleId,
  canManage,
  canViewActivity
}: {
  vehicleId: string;
  canManage: boolean;
  canViewActivity: boolean;
}) {
  const ws = useWorkspace();
  const openFloat = ws.openFloat;

  const detail = useQuery({
    queryKey: ["cad", "vehicle", vehicleId],
    queryFn: () => api.getVehicle(vehicleId)
  });

  const openEdit = () =>
    openFloat({
      dedupeKey: `edit-vehicle:${vehicleId}`,
      title: `Edit vehicle ${detail.data!.vehicle.plate}`,
      w: 540,
      h: 560,
      render: (ctl) => (
        <VehicleForm
          fields={detail.data!.fields}
          vehicle={detail.data!.vehicle}
          onSaved={() => {
            ctl.close();
            void detail.refetch();
          }}
          onCancel={ctl.close}
        />
      )
    });

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        {detail.isPending ? (
          <LoadingState label="Loading vehicle…" />
        ) : detail.isError ? (
          <ErrorState
            title="Couldn't load vehicle"
            description={errorMessage(detail.error)}
            onRetry={() => void detail.refetch()}
          />
        ) : (
          <div className="space-y-5 p-4">
            <DetailHeader
              title={detail.data.vehicle.plate}
              meta={
                <>
                  Owned by{" "}
                  <TextLink
                    onClick={() =>
                      openCivilian(
                        ws,
                        ws.access,
                        detail.data.vehicle.character.id,
                        detail.data.vehicle.character.displayName
                      )
                    }
                    className="text-foreground"
                  >
                    {detail.data.vehicle.character.displayName}
                  </TextLink>
                  , played by {detail.data.owner.displayName}
                </>
              }
              actions={
                <>
                  <VehiclePresence plate={detail.data.vehicle.plate} />
                  {canManage ? (
                    <Button variant="outline" size="sm" onClick={openEdit}>
                      Edit
                    </Button>
                  ) : null}
                </>
              }
            />

            <BoloAlerts bolos={detail.data.bolos} />
            {detail.data.flags
              .filter((flag) => flag.active)
              .map((flag) => (
                <DangerNotice key={flag.id} title={flag.label}>
                  {flag.reason ? <p>{flag.reason}</p> : null}
                </DangerNotice>
              ))}

            <FieldGrid fields={detail.data.fields} values={detail.data.vehicle.values} />

            <FlagsSection
              vehicleId={vehicleId}
              detail={detail.data}
              canManage={canManage}
            />

            <NotesSection
              vehicleId={vehicleId}
              detail={detail.data}
              canManage={canManage}
            />

            <ActivityFeed
              objectType="vehicle"
              objectId={vehicleId}
              canView={canViewActivity}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function FlagsSection({
  vehicleId,
  detail,
  canManage
}: {
  vehicleId: string;
  detail: VehicleDetailData;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [label, setLabel] = useState("");
  const [reason, setReason] = useState("");

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["cad", "vehicle", vehicleId] });
    void queryClient.invalidateQueries({ queryKey: ["cad", "vehicles"] });
    void queryClient.invalidateQueries({ queryKey: ["cad", "civilian"] });
    void queryClient.invalidateQueries({ queryKey: ["cad", "activity"] });
  };

  const raise = useMutation({
    mutationFn: () => api.addVehicleFlag(vehicleId, { label: label.trim(), reason: reason.trim() || null }),
    onSuccess: () => {
      setLabel("");
      setReason("");
      invalidate();
      toast({ title: "Flag raised", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const clear = useMutation({
    mutationFn: (flagId: string) => api.clearVehicleFlag(vehicleId, flagId),
    onSuccess: () => {
      invalidate();
      toast({ title: "Flag cleared", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  return (
    <section className="space-y-2">
      <SectionHeading>Flags</SectionHeading>

      {detail.flags.length === 0 ? (
        <SectionEmpty>No flags on this vehicle.</SectionEmpty>
      ) : (
        <ul className="space-y-2">
          {detail.flags.map((flag) => (
            <li key={flag.id} className="flex items-start gap-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className={flag.active ? "font-semibold" : "text-muted-foreground"}>{flag.label}</p>
                <p className="text-muted-foreground">
                  Raised by {flag.raisedByName ?? "staff"}, {formatDateTime(flag.createdAt)}
                  {flag.clearedAt
                    ? `. Cleared by ${flag.clearedByName ?? "staff"}, ${formatDateTime(flag.clearedAt)}`
                    : ""}
                </p>
              </div>
              {canManage && flag.active ? (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Clear the ${flag.label} flag`}
                  onClick={() => clear.mutate(flag.id)}
                  loading={clear.isPending && clear.variables === flag.id}
                >
                  Clear flag
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canManage ? (
        <form
          className="grid gap-3 pt-1 sm:grid-cols-[1fr_1.5fr_auto] sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            if (label.trim()) raise.mutate();
          }}
        >
            <Field required>
              <FieldLabel>New flag</FieldLabel>
              <FieldControl>
                <Input
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder="Stolen"
                  maxLength={60}
                />
              </FieldControl>
            </Field>
            <Field>
              <FieldLabel>Reason</FieldLabel>
              <FieldControl>
                <Input
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Reported stolen on 22 June"
                  maxLength={500}
                />
              </FieldControl>
            </Field>
            <Button type="submit" variant="outline" loading={raise.isPending} disabled={!label.trim()}>
              Raise flag
            </Button>
        </form>
      ) : null}
    </section>
  );
}

function NotesSection({
  vehicleId,
  detail,
  canManage
}: {
  vehicleId: string;
  detail: VehicleDetailData;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();
  const [body, setBody] = useState("");

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["cad", "vehicle", vehicleId] });
    void queryClient.invalidateQueries({ queryKey: ["cad", "activity"] });
  };

  const add = useMutation({
    mutationFn: () => api.addVehicleNote(vehicleId, body.trim()),
    onSuccess: () => {
      setBody("");
      invalidate();
      toast({ title: "Note added", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const remove = useMutation({
    mutationFn: (noteId: string) => api.removeVehicleNote(vehicleId, noteId),
    onSuccess: () => {
      invalidate();
      toast({ title: "Note deleted", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  return (
    <section className="space-y-2">
      <SectionHeading>Notes</SectionHeading>

      {detail.notes.length === 0 ? (
        <SectionEmpty>No notes on this vehicle.</SectionEmpty>
      ) : (
        <ul className="space-y-2">
          {detail.notes.map((note) => (
            <li key={note.id} className="flex items-start gap-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-wrap break-words">{note.body}</p>
                <p className="text-muted-foreground">
                  {note.authorName ?? "Staff"}, {formatDateTime(note.createdAt)}
                </p>
              </div>
              {canManage ? (
                <IconButton
                  size="xs"
                  variant="ghost"
                  label="Delete this note"
                  loading={remove.isPending && remove.variables === note.id}
                  onClick={() =>
                    confirm({
                      title: "Delete this note?",
                      description: "This can't be undone.",
                      confirmLabel: "Delete note",
                      destructive: true,
                      onConfirm: () => remove.mutateAsync(note.id).then(() => undefined)
                    })
                  }
                >
                  <Trash2 />
                </IconButton>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canManage ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (body.trim()) add.mutate();
          }}
        >
          <div className="space-y-2">
            <Textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Driver was cooperative, vehicle released at scene."
              rows={2}
              maxLength={2000}
            />
            <div>
              <Button type="submit" size="sm" variant="outline" loading={add.isPending} disabled={!body.trim()}>
                Add note
              </Button>
            </div>
          </div>
        </form>
      ) : null}
      {confirmDialog}
    </section>
  );
}
