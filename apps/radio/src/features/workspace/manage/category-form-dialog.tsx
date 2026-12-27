import { useEffect, useState } from "react";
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
  Field,
  FieldControl,
  FieldLabel,
  Input,
  useToast
} from "@openten8/ui";

import { useRadioActions } from "../../../lib/actions";
import { errorMessage } from "@openten8/api-client";
import type { RadioCategory } from "../../../lib/api";

interface CategoryFormDialogProps {
  category?: RadioCategory;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Create or rename a channel category (radio.channels.manage). */
export function CategoryFormDialog({ category, open, onOpenChange }: CategoryFormDialogProps) {
  const actions = useRadioActions();
  const { toast } = useToast();
  const isEdit = Boolean(category);

  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(category?.name ?? "");
    setError(null);
  }, [open, category]);

  const trimmed = name.trim();

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!trimmed) return;
    setSubmitting(true);
    setError(null);
    try {
      if (category) {
        await actions.renameCategory(category.id, trimmed);
        toast({ title: "Category renamed", variant: "success" });
      } else {
        await actions.createCategory(trimmed);
        toast({ title: `Created ${trimmed}`, variant: "success" });
      }
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{isEdit ? "Rename category" : "New category"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {error ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save the category</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <Field required>
              <FieldLabel>Name</FieldLabel>
              <FieldControl>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Patrol"
                  maxLength={80}
                  autoFocus
                  required
                />
              </FieldControl>
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting} disabled={!trimmed}>
              {isEdit ? "Save" : "Create category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
