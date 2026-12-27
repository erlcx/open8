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

import type { LicenseStatus } from "@openten8/types";

import type { License, LicenseType } from "../../lib/api";
import { useIssueLicense, useLicenseType, useUpdateLicense } from "../../lib/licenses";
import { errorMessage } from "@openten8/api-client";
import { FieldValueForm, type FieldValues } from "../records/field-value-form";
import { licenseStatusLabel } from "./record-status";

/** Statuses a license can open in (issue) vs. be moved to (edit). Revoke is separate. */
const ISSUE_STATUSES: LicenseStatus[] = ["active", "suspended"];
const EDIT_STATUSES: LicenseStatus[] = ["active", "suspended", "expired"];

interface LicenseFormDialogProps {
  characterId: string;
  /** Selectable license types (issue mode); ignored when editing. */
  licenseTypes: LicenseType[];
  /** When provided, edits this license instead of issuing one. */
  license?: License;
  trigger?: React.ReactNode;
}

function dateInputValue(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "";
}

export function LicenseFormDialog({
  characterId,
  licenseTypes,
  license,
  trigger
}: LicenseFormDialogProps) {
  const isEdit = Boolean(license);
  const { toast } = useToast();
  const issue = useIssueLicense();
  const update = useUpdateLicense(license?.id ?? "");
  const mutation = isEdit ? update : issue;

  const [open, setOpen] = useState(false);
  const [licenseTypeId, setLicenseTypeId] = useState(license?.licenseTypeId ?? "");
  const [status, setStatus] = useState<LicenseStatus>(license?.status ?? "active");
  const [expiresAt, setExpiresAt] = useState(dateInputValue(license?.expiresAt ?? null));
  const [values, setValues] = useState<FieldValues>(license?.values ?? {});

  // The chosen type's custom field schema (drives the dynamic form).
  const typeDetail = useLicenseType(licenseTypeId);
  const fields = typeDetail.data?.fields ?? [];

  function reset() {
    setLicenseTypeId(license?.licenseTypeId ?? "");
    setStatus(license?.status ?? "active");
    setExpiresAt(dateInputValue(license?.expiresAt ?? null));
    setValues(license?.values ?? {});
    mutation.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function handleTypeChange(next: string) {
    setLicenseTypeId(next);
    // Switching types changes the field schema, so clear stale values.
    setValues({});
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const expires = expiresAt ? expiresAt : null;

    if (isEdit && license) {
      update.mutate(
        { status: status as Exclude<LicenseStatus, "revoked">, expiresAt: expires, values },
        {
          onSuccess: () => {
            toast({ title: "License updated", variant: "success" });
            handleOpenChange(false);
          }
        }
      );
    } else {
      if (!licenseTypeId) return;
      issue.mutate(
        {
          licenseTypeId,
          characterId,
          status: status as Extract<LicenseStatus, "active" | "suspended">,
          expiresAt: expires,
          values
        },
        {
          onSuccess: () => {
            toast({ title: "License issued", variant: "success" });
            handleOpenChange(false);
          }
        }
      );
    }
  }

  const statusOptions = isEdit ? EDIT_STATUSES : ISSUE_STATUSES;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus aria-hidden />
            Issue license
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>{isEdit ? "Edit license" : "Issue a license"}</DialogTitle>
              <DialogDescription>
                {isEdit ? license?.licenseTypeName : "Issued to this character against a license type."}
              </DialogDescription>
            </DialogHeader>

            {mutation.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save license</AlertTitle>
                <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
              </Alert>
            ) : null}

            {!isEdit ? (
              <Field required>
                <FieldLabel>License type</FieldLabel>
                <Select value={licenseTypeId} onValueChange={handleTypeChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose a license type…" />
                  </SelectTrigger>
                  <SelectContent>
                    {licenseTypes.map((type) => (
                      <SelectItem key={type.id} value={type.id}>
                        {type.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}

            <Field required>
              <FieldLabel>Status</FieldLabel>
              <Select value={status} onValueChange={(value) => setStatus(value as LicenseStatus)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statusOptions.map((value) => (
                    <SelectItem key={value} value={value}>
                      {licenseStatusLabel[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel>Expires</FieldLabel>
              <FieldControl>
                <Input type="date" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} />
              </FieldControl>
            </Field>

            {licenseTypeId ? (
              <FieldValueForm fields={fields} values={values} onChange={setValues} />
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" loading={mutation.isPending} disabled={!isEdit && !licenseTypeId}>
                {isEdit ? "Save changes" : "Issue license"}
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
