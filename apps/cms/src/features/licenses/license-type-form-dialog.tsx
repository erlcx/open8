import { useState } from "react";
import { useNavigate } from "react-router-dom";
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
  Stack,
  Textarea,
  useToast
} from "@openten8/ui";

import { useCreateLicenseType } from "../../lib/licenses";
import { errorMessage } from "@openten8/api-client";

interface LicenseTypeFormDialogProps {
}

/** Create an owner-defined license type, then configure its fields on the detail page. */
export function LicenseTypeFormDialog({}: LicenseTypeFormDialogProps) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const create = useCreateLicenseType();

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [nameError, setNameError] = useState<string | undefined>(undefined);

  function reset() {
    setName("");
    setDescription("");
    setNameError(undefined);
    create.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setNameError("Enter a license type name.");
      return;
    }
    setNameError(undefined);

    create.mutate(
      { name: trimmed, description: description.trim() || null },
      {
        onSuccess: (licenseType) => {
          toast({ title: `Created ${licenseType.name}`, variant: "success" });
          handleOpenChange(false);
          navigate(`/records/license-types/${licenseType.slug}`);
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden />
          New license type
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>New license type</DialogTitle>
              <DialogDescription>Add a license type, then define the fields it captures.</DialogDescription>
            </DialogHeader>

            {create.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't create license type</AlertTitle>
                <AlertDescription>{errorMessage(create.error)}</AlertDescription>
              </Alert>
            ) : null}

            <Field required error={nameError}>
              <FieldLabel>Name</FieldLabel>
              <FieldControl>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Driver's License"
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
                  maxLength={1000}
                  placeholder="Standard license to operate a motor vehicle."
                />
              </FieldControl>
            </Field>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={create.isPending}>
                Cancel
              </Button>
              <Button type="submit" loading={create.isPending}>
                Create license type
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
