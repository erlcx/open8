import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Car, Flag, Pencil, Plus, Search, StickyNote, Trash2, X } from "lucide-react";
import {
  Badge,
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
  Stack,
  Textarea,
  useToast
} from "@open8/ui";

import { api, type CadAccess, type VehicleDetail as VehicleDetailData } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { useDebounced } from "../../lib/use-debounced";
import { ActivityFeed } from "../workspace/activity-feed";
import { PanelHeaderSlot } from "../workspace/panel-header-slot";
import { PanelEmpty, SectionEmpty, SectionHeading } from "../workspace/section";
import { useConfirm } from "../workspace/use-confirm";
import { useSurfaceTarget, useWorkspace } from "../workspace/workspace-context";
import { VehicleForm } from "./vehicle-form-dialog";
import { BoloAlerts } from "./bolos-surface";
import { openCivilian } from "./civilians-surface";
import { FieldGrid } from "./field-grid";
import { VehiclePresenceBadge } from "./in-game-badge";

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
    title: plate ? `Vehicle · ${plate}` : "Vehicle",
    icon: <Car />,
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
                icon: <Car />,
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
            <Plus aria-hidden />
            Register
          </Button>
        ) : null}
      </PanelHeaderSlot>

      <PanelToolbar>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={plate}
            onChange={(event) => setPlate(event.target.value)}
            placeholder="ABC-123"
            className="h-8 pl-8 uppercase placeholder:normal-case"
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
            icon={<Car aria-hidden />}
            title={params.plate || params.owner ? "No matching vehicles" : "No vehicles registered"}
            description={
              params.plate || params.owner
                ? "No registered vehicle matches that plate or owner."
                : "Vehicles registered in this community show up here."
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {results.data.vehicles.map((vehicle) => (
              <li key={vehicle.id}>
                <ContextMenu>
                  <ContextMenuTrigger asChild>
                    <button
                      type="button"
                      onClick={() => onSelect(vehicle.id, vehicle.plate)}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent [[data-density=compact]_&]:py-1.5"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-mono text-sm font-medium">{vehicle.plate}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {vehicle.character.displayName}
                        </span>
                      </span>
                      <VehiclePresenceBadge plate={vehicle.plate} />
                      {vehicle.activeFlags > 0 ? (
                        <Badge variant="destructive" className="gap-1">
                          <Flag aria-hidden className="size-3" />
                          {vehicle.activeFlags}
                        </Badge>
                      ) : null}
                    </button>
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

  return (
    <div className="flex h-full flex-col">
      {canManage && detail.data ? (
        <div className="flex items-center gap-2 border-b border-border p-2">
          <Button
            variant="outline"
            size="xs"
            className="ml-auto"
            onClick={() =>
              openFloat({
                dedupeKey: `edit-vehicle:${vehicleId}`,
                title: `Edit vehicle · ${detail.data!.vehicle.plate}`,
                icon: <Pencil />,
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
          <LoadingState label="Loading vehicle…" />
        ) : detail.isError ? (
          <ErrorState
            title="Couldn't load vehicle"
            description={errorMessage(detail.error)}
            onRetry={() => void detail.refetch()}
          />
        ) : (
          <div className="space-y-5 p-4">
            <header>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-mono text-lg font-semibold">{detail.data.vehicle.plate}</h2>
                <VehiclePresenceBadge plate={detail.data.vehicle.plate} />
                {detail.data.flags.filter((flag) => flag.active).length > 0 ? (
                  <Badge variant="destructive" className="gap-1">
                    <Flag aria-hidden className="size-3" />
                    {detail.data.flags.filter((flag) => flag.active).length} active flag
                    {detail.data.flags.filter((flag) => flag.active).length === 1 ? "" : "s"}
                  </Badge>
                ) : null}
              </div>
              <p className="text-sm text-muted-foreground">
                Owner:{" "}
                <button
                  type="button"
                  onClick={() =>
                    openCivilian(
                      ws,
                      ws.access,
                      detail.data.vehicle.character.id,
                      detail.data.vehicle.character.displayName
                    )
                  }
                  className="font-medium text-primary underline-offset-2 hover:underline"
                >
                  {detail.data.vehicle.character.displayName}
                </button>{" "}
                · {detail.data.owner.displayName}
              </p>
            </header>

            <BoloAlerts bolos={detail.data.bolos} />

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
      <SectionHeading icon={<Flag aria-hidden />}>Flags</SectionHeading>

      {detail.flags.length === 0 ? (
        <SectionEmpty
          icon={<Flag aria-hidden />}
          title="No flags on this vehicle"
          description={canManage ? "Raise one below if this plate needs to be stopped." : undefined}
        />
      ) : (
        <ul className="space-y-1.5">
          {detail.flags.map((flag) => (
            <li
              key={flag.id}
              className="flex items-start gap-2 rounded-md border border-border px-3 py-2 text-sm"
            >
              <Badge variant={flag.active ? "destructive" : "neutral"}>{flag.label}</Badge>
              <div className="min-w-0 flex-1">
                {flag.reason ? <p className="break-words">{flag.reason}</p> : null}
                {/* When it went up, and when it came down — the dates the panel
                    used to drop, which is what dates a stop. */}
                <p className="text-xs text-muted-foreground">
                  Raised by {flag.raisedByName ?? "staff"} · {new Date(flag.createdAt).toLocaleString()}
                </p>
                {!flag.active ? (
                  <p className="text-xs text-muted-foreground">
                    Cleared by {flag.clearedByName ?? "staff"}
                    {flag.clearedAt ? ` · ${new Date(flag.clearedAt).toLocaleString()}` : ""}
                  </p>
                ) : null}
              </div>
              {canManage && flag.active ? (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Clear the ${flag.label} flag`}
                  onClick={() => clear.mutate(flag.id)}
                  loading={clear.isPending && clear.variables === flag.id}
                >
                  <X aria-hidden />
                  Clear
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {canManage ? (
        <form
          className="rounded-md border border-border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (label.trim()) raise.mutate();
          }}
        >
          <Stack gap="sm">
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
                  placeholder="Reported stolen on 6/22"
                  maxLength={500}
                />
              </FieldControl>
            </Field>
            <div>
              <Button type="submit" size="sm" loading={raise.isPending} disabled={!label.trim()}>
                <Flag aria-hidden />
                Raise flag
              </Button>
            </div>
          </Stack>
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
      toast({ title: "Note removed", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  return (
    <section className="space-y-2">
      <SectionHeading icon={<StickyNote aria-hidden />}>Officer notes</SectionHeading>

      {detail.notes.length === 0 ? (
        <SectionEmpty
          icon={<StickyNote aria-hidden />}
          title="No notes on this vehicle"
          description={canManage ? "Leave what the next officer to run this plate should know." : undefined}
        />
      ) : (
        <ul className="space-y-1.5">
          {detail.notes.map((note) => (
            <li key={note.id} className="rounded-md border border-border px-3 py-2 text-sm">
              <p className="whitespace-pre-wrap break-words">{note.body}</p>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-xs text-muted-foreground">
                  {note.authorName ?? "Staff"} · {new Date(note.createdAt).toLocaleString()}
                </span>
                {canManage ? (
                  <IconButton
                    size="xs"
                    variant="ghost"
                    label="Delete this note"
                    loading={remove.isPending && remove.variables === note.id}
                    onClick={() =>
                      confirm({
                        title: "Delete this note?",
                        description: "The note is removed from the vehicle's record. This can't be undone.",
                        confirmLabel: "Delete note",
                        destructive: true,
                        onConfirm: () => remove.mutateAsync(note.id).then(() => undefined)
                      })
                    }
                  >
                    <Trash2 />
                  </IconButton>
                ) : null}
              </div>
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
          <Stack gap="sm">
            <Textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Driver was cooperative; vehicle released at scene."
              rows={2}
              maxLength={2000}
            />
            <div>
              <Button type="submit" size="sm" variant="outline" loading={add.isPending} disabled={!body.trim()}>
                <Plus aria-hidden />
                Add note
              </Button>
            </div>
          </Stack>
        </form>
      ) : null}
      {confirmDialog}
    </section>
  );
}
