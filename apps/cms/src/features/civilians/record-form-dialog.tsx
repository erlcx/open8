import { useState } from "react";
import { Plus } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  useToast
} from "@openten8/ui";
import { citationStatuses, warrantStatuses } from "@openten8/types";

import type { CivilianRecord, FieldDefinition } from "../../lib/api";
import { useCreateRecord, useUpdateRecord } from "../../lib/records";
import { errorMessage } from "@openten8/api-client";
import { FieldValueForm, type FieldValues } from "../records/field-value-form";
import { recordStatus, type RecordTypeMeta } from "./record-status";

/** Allowed status values + the status a record opens in, per type. */
function statusesFor(type: RecordTypeMeta): readonly string[] {
  if (type.type === "citation") return citationStatuses;
  if (type.type === "warrant") return warrantStatuses;
  return [];
}

function initialStatus(type: RecordTypeMeta): string {
  if (type.type === "citation") return "issued";
  if (type.type === "warrant") return "active";
  return "";
}

function toDateTimeLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

interface RecordFormDialogProps {
  characterId: string;
  recordTypeMeta: RecordTypeMeta;
  fields: FieldDefinition[];
  /** When provided, edits this record instead of creating one. */
  record?: CivilianRecord;
  trigger?: React.ReactNode;
}

export function RecordFormDialog({
  characterId,
  recordTypeMeta,
  fields,
  record,
  trigger
}: RecordFormDialogProps) {
  const isEdit = Boolean(record);
  const { toast } = useToast();
  const create = useCreateRecord(recordTypeMeta.type);
  const update = useUpdateRecord(recordTypeMeta.type, record?.id ?? "");
  const mutation = isEdit ? update : create;

  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(record?.status ?? initialStatus(recordTypeMeta));
  const [occurredAt, setOccurredAt] = useState(record ? toDateTimeLocal(record.occurredAt) : "");
  const [values, setValues] = useState<FieldValues>(record?.values ?? {});

  const statusOptions = statusesFor(recordTypeMeta);

  function reset() {
    setStatus(record?.status ?? initialStatus(recordTypeMeta));
    setOccurredAt(record ? toDateTimeLocal(record.occurredAt) : "");
    setValues(record?.values ?? {});
    mutation.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const input = {
      status: recordTypeMeta.hasStatus ? status : undefined,
      occurredAt: occurredAt ? new Date(occurredAt).toISOString() : undefined,
      values
    };

    if (isEdit && record) {
      update.mutate(input, {
        onSuccess: () => {
          toast({ title: `${recordTypeMeta.label} updated`, variant: "success" });
          handleOpenChange(false);
        }
      });
    } else {
      create.mutate(
        { characterId, ...input },
        {
          onSuccess: () => {
            toast({ title: `${recordTypeMeta.label} created`, variant: "success" });
            handleOpenChange(false);
          }
        }
      );
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus aria-hidden />
            New {recordTypeMeta.label.toLowerCase()}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>
                {isEdit ? `Edit ${recordTypeMeta.label.toLowerCase()}` : `New ${recordTypeMeta.label.toLowerCase()}`}
              </DialogTitle>
              <DialogDescription>Recorded against this character.</DialogDescription>
            </DialogHeader>

            {mutation.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save record</AlertTitle>
                <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
              </Alert>
            ) : null}

            {recordTypeMeta.hasStatus ? (
              <Field required>
                <FieldLabel>Status</FieldLabel>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((value) => (
                      <SelectItem key={value} value={value}>
                        {recordStatus(value)?.label ?? value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}

            <Field>
              <FieldLabel>Occurred at</FieldLabel>
              <FieldControl>
                <Input
                  type="datetime-local"
                  value={occurredAt}
                  onChange={(event) => setOccurredAt(event.target.value)}
                />
              </FieldControl>
            </Field>

            <FieldValueForm
              fields={fields}
              values={values}
              onChange={setValues}
              autoFill
            />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" loading={mutation.isPending}>
                {isEdit ? "Save changes" : `Create ${recordTypeMeta.label.toLowerCase()}`}
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
