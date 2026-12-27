import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldControl,
  FieldLabel,
  SaveBar,
  Stack,
  Textarea,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { DepartmentDetail } from "../../lib/api";
import { useArchiveDepartment, useUpdateDepartment } from "../../lib/departments";
import { useDraft } from "../../lib/use-draft";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { archiveConsequence } from "./archive-copy";
import {
  checkDepartment,
  cleanDepartment,
  departmentInput,
  departmentValues,
  DepartmentFields,
  type DepartmentErrors
} from "./department-fields";

export function DepartmentSettings({ department }: { department: DepartmentDetail }) {
  const { toast } = useToast();
  const mutation = useUpdateDepartment(department.id);
  const { draft, edit, discard, dirty } = useDraft(departmentValues(department));
  useUnsavedChanges(dirty);
  const [errors, setErrors] = useState<DepartmentErrors>({});

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const next = cleanDepartment(draft);
    const problems = checkDepartment(next);
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;

    edit(next);
    mutation.mutate(departmentInput(next), {
      onSuccess: () => toast({ title: "Department saved", variant: "success" })
    });
  }

  return (
    <Stack gap="lg" className="max-w-2xl">
      <form onSubmit={handleSubmit} noValidate>
        <Stack gap="md">
          {mutation.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't save the department</AlertTitle>
              <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
            </Alert>
          ) : null}
          <Card className="p-5">
            <Stack gap="md">
              <DepartmentFields values={draft} errors={errors} onChange={edit} />
            </Stack>
          </Card>
          <SaveBar
            dirty={dirty}
            saving={mutation.isPending}
            onDiscard={() => {
              discard();
              setErrors({});
            }}
          />
        </Stack>
      </form>

      {department.viewer.canArchive ? (
        <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Archive department</CardTitle>
            <p className="text-sm text-muted-foreground">{archiveConsequence}</p>
          </div>
          <ArchiveDepartmentDialog department={department} />
        </Card>
      ) : null}
    </Stack>
  );
}

function ArchiveDepartmentDialog({
  department
}: {
  department: DepartmentDetail;
}) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const mutation = useArchiveDepartment(department.id);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");

  function close() {
    setOpen(false);
    setReason("");
    mutation.reset();
  }

  function handleArchive() {
    mutation.mutate(reason.trim() || undefined, {
      onSuccess: () => {
        toast({ title: `Archived ${department.name}`, variant: "success" });
        navigate("/departments", alreadySaved);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <Button variant="destructive" className="shrink-0 self-start sm:self-auto" onClick={() => setOpen(true)}>
        Archive department
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Archive {department.name}?</DialogTitle>
          <DialogDescription>
            {archiveConsequence}
          </DialogDescription>
        </DialogHeader>

        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't archive the department</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        <Field>
          <FieldLabel>Reason</FieldLabel>
          <FieldControl>
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Merged into Highway Patrol"
              autoFocus
            />
          </FieldControl>
        </Field>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" loading={mutation.isPending} onClick={handleArchive}>
            Archive department
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
