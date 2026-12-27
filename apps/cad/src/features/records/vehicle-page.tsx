import { useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import {
  Button,
  Field,
  FieldControl,
  FieldLabel,
  IconButton,
  Input,
  Textarea,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { ActivityFeed } from "../../components/activity-feed";
import { SectionEmpty } from "../../components/section";
import { useConfirm } from "../../components/use-confirm";
import { api, type VehicleDetail } from "../../lib/api";
import { formatDate, formatDateTime } from "../../lib/dates";
import { canUseModule } from "../../lib/modules";
import { paths } from "../../lib/paths";
import { useCad } from "../shell/cad-context";
import { BoloForm } from "./bolo-form-dialog";
import { BoloNotices } from "./danger";
import { FieldGrid } from "./field-grid";
import { DialogForm, FormDialog } from "./form-dialog";
import { VehiclePresence } from "./in-game-badge";
import { CharacterLink } from "./links";
import { DetailLayout, DetailSection, RecordDetail } from "./record-detail";
import { DangerNotice, vehicleSummary } from "./shared";
import { VehicleForm } from "./vehicle-form-dialog";

export function VehiclePage() {
  const { id = "" } = useParams();
  const query = useQuery({ queryKey: ["cad", "vehicle", id], queryFn: () => api.getVehicle(id) });
  return (
    <RecordDetail list={{ path: "/records/vehicles", label: "Vehicles" }} query={query} noun="vehicle">
      {(detail, back) => <Vehicle detail={detail} back={back} />}
    </RecordDetail>
  );
}

/** Flags show on the vehicle, in the lists and on its owner's page. */
function useRefreshVehicle() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of ["vehicle", "vehicles", "civilian", "activity"]) {
      void queryClient.invalidateQueries({ queryKey: ["cad", key] });
    }
  };
}

function Vehicle({ detail, back }: { detail: VehicleDetail; back: ReactNode }) {
  const access = useCad();
  const { vehicle, fields, owner, flags, bolos } = detail;
  const { character } = vehicle;
  const canManage = access.capabilities.canManageVehicles;
  const [open, setOpen] = useState<"edit" | "flag" | "bolo" | null>(null);
  const close = () => setOpen(null);
  const { toast } = useToast();
  const refresh = useRefreshVehicle();

  const clearFlag = useMutation({
    mutationFn: (flagId: string) => api.clearVehicleFlag(vehicle.id, flagId),
    onSuccess: refresh,
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const cleared = flags.filter((flag) => !flag.active);

  return (
    <>
      <DetailLayout
        back={back}
        title={vehicle.plate}
        description={
          <span className="flex flex-wrap items-center gap-x-4">
            {vehicleSummary(vehicle.values, fields)}
            <VehiclePresence plate={vehicle.plate} />
          </span>
        }
        actions={
          <>
            {canManage ? (
              <>
                <Button variant="outline" onClick={() => setOpen("edit")}>
                  Edit
                </Button>
                <Button variant="outline" onClick={() => setOpen("flag")}>
                  Flag vehicle
                </Button>
              </>
            ) : null}
            {access.capabilities.canManageBolos && canUseModule(access, "bolos") ? (
              <Button variant="outline" onClick={() => setOpen("bolo")}>
                Put out BOLO
              </Button>
            ) : null}
          </>
        }
        danger={
          <>
            <BoloNotices bolos={bolos} subjectId={vehicle.id} />
            {flags
              .filter((flag) => flag.active)
              .map((flag) => (
                <DangerNotice
                  key={flag.id}
                  title={flag.label}
                  actions={
                    canManage ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-foreground/50"
                        aria-label={`Clear the ${flag.label} flag`}
                        loading={clearFlag.isPending && clearFlag.variables === flag.id}
                        onClick={() => clearFlag.mutate(flag.id)}
                      >
                        Clear flag
                      </Button>
                    ) : null
                  }
                >
                  {flag.reason ? <p>{flag.reason}</p> : null}
                  <p>
                    Flagged {formatDate(flag.createdAt)}
                    {flag.raisedByName ? ` by ${flag.raisedByName}` : ""}
                  </p>
                </DangerNotice>
              ))}
            {character.activeWarrants > 0 ? (
              <DangerNotice
                title={`${character.displayName}, the owner, is wanted`}
                to={canUseModule(access, "civilians") ? paths.character(character.id) : undefined}
              >
                <p>{character.activeWarrants === 1 ? "Active warrant" : `${character.activeWarrants} active warrants`}</p>
              </DangerNotice>
            ) : null}
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm">
            Owned by <CharacterLink id={character.id} name={character.displayName} />
            <span className="text-muted-foreground">, played by {owner.displayName}</span>
          </p>
          <FieldGrid fields={fields} values={vehicle.values} />
        </div>

        <Notes detail={detail} canManage={canManage} />

        {cleared.length > 0 ? (
          <DetailSection title="Past flags">
            <ul className="space-y-2 text-sm">
              {cleared.map((flag) => (
                <li key={flag.id}>
                  <p>
                    {flag.label}
                    {flag.reason ? `. ${flag.reason}` : ""}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    Flagged {formatDate(flag.createdAt)}
                    {flag.raisedByName ? ` by ${flag.raisedByName}` : ""}
                    {flag.clearedAt ? `, cleared ${formatDate(flag.clearedAt)}` : ""}
                    {flag.clearedByName ? ` by ${flag.clearedByName}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </DetailSection>
        ) : null}

        <ActivityFeed objectType="vehicle" objectId={vehicle.id} canView />
      </DetailLayout>

      <FormDialog open={open === "edit"} onClose={close} title={`Edit ${vehicle.plate}`}>
        <VehicleForm
          fields={fields}
          vehicle={vehicle}
          onSaved={() => {
            refresh();
            close();
          }}
          onCancel={close}
        />
      </FormDialog>
      <FormDialog open={open === "flag"} onClose={close} title={`Flag ${vehicle.plate}`}>
        <FlagForm vehicleId={vehicle.id} onDone={close} />
      </FormDialog>
      <FormDialog open={open === "bolo"} onClose={close} title="Put out BOLO">
        <BoloForm
          subject={{ type: "vehicle", id: vehicle.id, plate: vehicle.plate }}
          onSaved={close}
          onCancel={close}
        />
      </FormDialog>
    </>
  );
}

function FlagForm({ vehicleId, onDone }: { vehicleId: string; onDone: () => void }) {
  const [label, setLabel] = useState("");
  const [reason, setReason] = useState("");
  const refresh = useRefreshVehicle();
  const mutation = useMutation({
    mutationFn: () => api.addVehicleFlag(vehicleId, { label: label.trim(), reason: reason.trim() || null }),
    onSuccess: () => {
      refresh();
      onDone();
    }
  });

  return (
    <DialogForm
      submitLabel="Flag vehicle"
      canSubmit={label.trim().length > 0}
      pending={mutation.isPending}
      error={mutation.error}
      onSubmit={() => mutation.mutate()}
      onCancel={onDone}
    >
      <Field required>
        <FieldLabel>Flag</FieldLabel>
        <FieldControl>
          <Input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Stolen"
            maxLength={60}
            autoFocus
            required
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
    </DialogForm>
  );
}

function Notes({ detail, canManage }: { detail: VehicleDetail; canManage: boolean }) {
  const vehicleId = detail.vehicle.id;
  const [body, setBody] = useState("");
  const { toast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const refresh = useRefreshVehicle();

  const add = useMutation({
    mutationFn: () => api.addVehicleNote(vehicleId, body.trim()),
    onSuccess: () => {
      setBody("");
      refresh();
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  return (
    <DetailSection title="Notes">
      {detail.notes.length === 0 ? (
        canManage ? null : <SectionEmpty>No notes.</SectionEmpty>
      ) : (
        <ul className="mb-3 space-y-3 text-sm">
          {detail.notes.map((note) => (
            <li key={note.id} className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-wrap break-words">{note.body}</p>
                <p className="text-[13px] text-muted-foreground">
                  {[note.authorName, formatDateTime(note.createdAt)].filter(Boolean).join(", ")}
                </p>
              </div>
              {canManage ? (
                <IconButton
                  size="sm"
                  variant="ghost"
                  label="Delete this note"
                  onClick={() =>
                    confirm({
                      title: "Delete this note?",
                      description: "This can't be undone.",
                      confirmLabel: "Delete note",
                      destructive: true,
                      onConfirm: async () => {
                        await api.removeVehicleNote(vehicleId, note.id);
                        refresh();
                      }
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
          className="flex max-w-xl flex-col items-start gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (body.trim() && !add.isPending) add.mutate();
          }}
        >
          <Textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            aria-label="New note"
            placeholder="Driver was cooperative, vehicle released at scene"
            rows={2}
            maxLength={2000}
            className="min-h-0"
          />
          <Button type="submit" variant="outline" loading={add.isPending} disabled={!body.trim()}>
            Add note
          </Button>
        </form>
      ) : null}
      {confirmDialog}
    </DetailSection>
  );
}
