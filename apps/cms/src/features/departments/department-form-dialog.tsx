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
  FieldDescription,
  FieldLabel,
  Input,
  Stack,
  Textarea,
  useToast
} from "@open8/ui";

import { useCreateDepartment, useUpdateDepartment } from "../../lib/departments";
import { errorMessage } from "@open8/api-client";
import { api, type Department } from "../../lib/api";
import { CommunityImagePicker } from "@open8/ui";

interface DepartmentFormDialogProps {
  /** When provided, the dialog edits this department instead of creating one. */
  department?: Department;
  /** Custom trigger element. Defaults to a "New department" button for create. */
  trigger?: React.ReactNode;
  /**
   * Controlled open state. When `onOpenChange` is provided the dialog is driven by
   * the parent and renders no trigger — used to open it from a row actions menu.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/** Create or edit a department through the real department API. */
export function DepartmentFormDialog({ trigger, open, onOpenChange, ...form }: DepartmentFormDialogProps) {
  const controlled = onOpenChange !== undefined;
  const [internalOpen, setInternalOpen] = useState(false);
  const setOpen = onOpenChange ?? setInternalOpen;

  return (
    <Dialog open={controlled ? open ?? false : internalOpen} onOpenChange={setOpen}>
      {controlled ? null : (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button>
              <Plus aria-hidden />
              New department
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent>
        <DepartmentForm {...form} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so every opening starts from the saved values. */
function DepartmentForm({
  department,
  onClose
}: Omit<DepartmentFormDialogProps, "trigger" | "open" | "onOpenChange"> & { onClose: () => void }) {
  const isEdit = Boolean(department);
  const { toast } = useToast();
  const create = useCreateDepartment();
  const update = useUpdateDepartment(department?.id ?? "");
  const mutation = isEdit ? update : create;

  const [name, setName] = useState(department?.name ?? "");
  const [shortName, setShortName] = useState(department?.shortName ?? "");
  const [callsignFormat, setCallsignFormat] = useState(department?.callsignFormat ?? "");
  const [iconUrl, setIconUrl] = useState<string | null>(department?.iconUrl ?? null);
  const [description, setDescription] = useState(department?.description ?? "");
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [shortNameError, setShortNameError] = useState<string | undefined>(undefined);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedShortName = shortName.trim();
    setNameError(trimmedName.length < 2 ? "Enter a department name (at least 2 characters)." : undefined);
    setShortNameError(trimmedShortName.length < 1 ? "Enter a short name." : undefined);
    if (trimmedName.length < 2 || trimmedShortName.length < 1) {
      return;
    }

    const input = {
      name: trimmedName,
      shortName: trimmedShortName,
      callsignFormat: callsignFormat.trim().toUpperCase() || null,
      iconUrl,
      description: description.trim() || null
    };

    mutation.mutate(input, {
      onSuccess: (saved) => {
        toast({ title: isEdit ? "Department updated" : `Created ${saved.name}`, variant: "success" });
        onClose();
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Stack gap="md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit department" : "Create a department"}</DialogTitle>
          <DialogDescription>
            Departments group members, callsigns, leadership, and rank ladders.
          </DialogDescription>
        </DialogHeader>

        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>{isEdit ? "Couldn't save department" : "Couldn't create department"}</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        <Field required error={nameError}>
          <FieldLabel>Name</FieldLabel>
          <FieldControl>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Liberty State Police"
              autoFocus
              maxLength={120}
              required
            />
          </FieldControl>
        </Field>

        <Field>
          <FieldLabel>Icon</FieldLabel>
          <CommunityImagePicker
            api={api}
            scope="department_icon"
            value={iconUrl}
            onChange={setIconUrl}
          />
          <FieldDescription>Shown across the CMS.</FieldDescription>
        </Field>

        <Field required error={shortNameError}>
          <FieldLabel>Short name</FieldLabel>
          <FieldControl>
            <Input
              value={shortName}
              onChange={(event) => setShortName(event.target.value)}
              placeholder="LSP"
              maxLength={24}
              required
            />
          </FieldControl>
          <FieldDescription>Shown in compact UI and used as the department's URL.</FieldDescription>
        </Field>

        <Field>
          <FieldLabel>Callsign format</FieldLabel>
          <FieldControl>
            <Input
              value={callsignFormat}
              onChange={(event) => setCallsignFormat(event.target.value)}
              placeholder="1L-NN"
              maxLength={32}
              className="font-mono"
            />
          </FieldControl>
          <FieldDescription>
            Each <span className="font-mono">N</span> becomes a digit; other characters stay fixed.
          </FieldDescription>
        </Field>

        <Field>
          <FieldLabel>Description</FieldLabel>
          <FieldControl>
            <Textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="Statewide patrol and traffic enforcement."
            />
          </FieldControl>
        </Field>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {isEdit ? "Save changes" : "Create department"}
          </Button>
        </DialogFooter>
      </Stack>
    </form>
  );
}
