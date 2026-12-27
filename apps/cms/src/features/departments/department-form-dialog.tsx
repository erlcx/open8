import { useState } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Stack,
  useToast
} from "@open8/ui";

import { departmentColors } from "@open8/types";

import { useCreateDepartment, useDepartments, useUpdateDepartment } from "../../lib/departments";
import { errorMessage } from "@open8/api-client";
import type { Department } from "../../lib/api";
import {
  checkDepartment,
  cleanDepartment,
  departmentInput,
  departmentValues,
  DepartmentFields,
  type DepartmentErrors,
  type DepartmentValues
} from "./department-fields";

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
            <Button>New department</Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent aria-describedby={undefined} className="max-w-xl">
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
  const { toast } = useToast();
  const existing = useDepartments();
  const create = useCreateDepartment();
  const update = useUpdateDepartment(department?.id ?? "");
  const mutation = department ? update : create;

  const [values, setValues] = useState<DepartmentValues>(() =>
    department
      ? departmentValues(department)
      : {
          name: "",
          shortName: "",
          // One no other department has, while there are any left.
          color:
            departmentColors.find((color) => !existing.data?.some((other) => other.color === color)) ??
            departmentColors[0],
          callsignFormat: "",
          iconUrl: null,
          description: ""
        }
  );
  const [errors, setErrors] = useState<DepartmentErrors>({});

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const next = cleanDepartment(values);
    const problems = checkDepartment(next);
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;

    mutation.mutate(departmentInput(next), {
      onSuccess: (saved) => {
        toast({ title: department ? `Saved ${saved.name}` : `Created ${saved.name}`, variant: "success" });
        onClose();
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Stack gap="md">
        <DialogHeader>
          <DialogTitle>{department ? `Edit ${department.name}` : "New department"}</DialogTitle>
        </DialogHeader>

        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>{department ? "Couldn't save the department" : "Couldn't create the department"}</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        <DepartmentFields
          values={values}
          errors={errors}
          onChange={(change) => setValues((current) => ({ ...current, ...change }))}
        />

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            {department ? "Save changes" : "Create department"}
          </Button>
        </DialogFooter>
      </Stack>
    </form>
  );
}
