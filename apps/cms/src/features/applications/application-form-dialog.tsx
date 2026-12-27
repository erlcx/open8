import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Combobox,
  DepartmentCrest,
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
  Textarea,
  useToast
} from "@open8/ui";
import type { ApplicationFormKind } from "@open8/types";

import { useDepartments } from "../../lib/departments";
import { useCreateApplicationForm } from "../../lib/applications";
import { errorMessage } from "@open8/api-client";
import { useCommunityContext } from "../communities/community-layout";

/** Create an application form, then configure its questions on the detail page. */
export function ApplicationFormDialog() {
  const { viewer } = useCommunityContext();
  const { toast } = useToast();
  const navigate = useNavigate();
  const create = useCreateApplicationForm();
  const departments = useDepartments();

  // Staff create any form; department editors only department forms for their own.
  const canManageAll = viewer.canManageApplications;
  const editableDepartments = (departments.data ?? []).filter(
    (department) => canManageAll || viewer.applicationEditDepartmentIds.includes(department.id)
  );

  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ApplicationFormKind>(canManageAll ? "community" : "department");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [targetDepartmentId, setTargetDepartmentId] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);

  function reset() {
    setKind(canManageAll ? "community" : "department");
    setTitle("");
    setDescription("");
    setTargetDepartmentId("");
    setError(undefined);
    create.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed.length < 2) {
      setError("Enter a form title.");
      return;
    }
    if (kind === "department" && !targetDepartmentId) {
      setError("Choose the department this form recruits into.");
      return;
    }
    setError(undefined);

    create.mutate(
      {
        kind,
        title: trimmed,
        description: description.trim() || null,
        targetDepartmentId: kind === "department" ? targetDepartmentId : null
      },
      {
        onSuccess: (form) => {
          toast({ title: `Created ${form.title}`, variant: "success" });
          handleOpenChange(false);
          navigate(`/applications/${form.slug}`);
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>New form</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>New form</DialogTitle>
              <DialogDescription>You add the questions next. Nobody sees it until you open it.</DialogDescription>
            </DialogHeader>

            {create.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create the form</AlertTitle>
                <AlertDescription>{errorMessage(create.error)}</AlertDescription>
              </Alert>
            ) : null}

            {canManageAll ? (
              <Field required>
                <FieldLabel>For joining</FieldLabel>
                <Select value={kind} onValueChange={(value) => setKind(value as ApplicationFormKind)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="community">The community</SelectItem>
                    <SelectItem value="department">A department</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            ) : null}

            {kind === "department" ? (
              <Field required error={error && !targetDepartmentId ? error : undefined}>
                <FieldLabel>Department</FieldLabel>
                <Combobox
                  options={editableDepartments.map((department) => ({
                    value: department.id,
                    label: department.name,
                    icon: <DepartmentCrest department={department} size="sm" />
                  }))}
                  value={targetDepartmentId}
                  onChange={setTargetDepartmentId}
                  placeholder={departments.isPending ? "Loading departments…" : "Choose a department"}
                  searchPlaceholder="Search departments"
                  emptyText="No departments"
                  disabled={departments.isPending}
                  aria-label="Select a department"
                />
              </Field>
            ) : null}

            <Field required error={error && (kind !== "department" || Boolean(targetDepartmentId)) ? error : undefined}>
              <FieldLabel>Title</FieldLabel>
              <FieldControl>
                <Input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder={kind === "department" ? "Police Department application" : "Community membership application"}
                  autoFocus
                  maxLength={120}
                  required
                />
              </FieldControl>
            </Field>

            <Field>
              <FieldLabel>Description</FieldLabel>
              <FieldControl>
                <Textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={2}
                  maxLength={2000}
                  placeholder="Recruiting for night patrol. Interviews on weekends."
                />
              </FieldControl>
            </Field>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={create.isPending}>
                Cancel
              </Button>
              <Button type="submit" loading={create.isPending}>
                Create form
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
