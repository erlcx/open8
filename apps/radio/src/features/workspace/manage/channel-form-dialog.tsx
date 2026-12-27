import { useEffect, useState } from "react";
import {
  radioTransmitModeDescriptions,
  radioTransmitModeLabels,
  radioTransmitModes,
  type RadioTransmitMode
} from "@openten8/types";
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
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  useToast
} from "@openten8/ui";

import { useRadioActions } from "../../../lib/actions";
import { errorMessage } from "@openten8/api-client";
import type { RadioCategory, RadioChannelNode } from "../../../lib/api";

const NO_CATEGORY = "__none__";

interface ChannelFormDialogProps {
  categories: RadioCategory[];
  /** Present to edit; absent to create. */
  channel?: RadioChannelNode;
  /** Preselected category when creating inside a category section. */
  defaultCategoryId?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Create or edit a radio channel (radio.channels.manage). */
export function ChannelFormDialog({
  categories,
  channel,
  defaultCategoryId,
  open,
  onOpenChange
}: ChannelFormDialogProps) {
  const actions = useRadioActions();
  const { toast } = useToast();
  const isEdit = Boolean(channel);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState<string>(NO_CATEGORY);
  const [userLimit, setUserLimit] = useState("");
  const [locked, setLocked] = useState(false);
  const [transmitMode, setTransmitMode] = useState<RadioTransmitMode>("open");
  const [isDefault, setIsDefault] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset the form to the current entity whenever the dialog opens.
  useEffect(() => {
    if (!open) return;
    setName(channel?.name ?? "");
    setDescription(channel?.description ?? "");
    setCategoryId(channel?.categoryId ?? defaultCategoryId ?? NO_CATEGORY);
    setUserLimit(channel?.userLimit != null ? String(channel.userLimit) : "");
    setLocked(channel?.locked ?? false);
    setTransmitMode(channel?.transmitMode ?? "open");
    setIsDefault(channel?.isDefault ?? false);
    setError(null);
  }, [open, channel, defaultCategoryId]);

  const trimmedName = name.trim();
  const parsedLimit = userLimit.trim() === "" ? null : Number(userLimit);
  const limitInvalid =
    parsedLimit !== null && (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 1000);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!trimmedName || limitInvalid) return;
    setSubmitting(true);
    setError(null);
    const nextCategoryId = categoryId === NO_CATEGORY ? null : categoryId;
    try {
      if (!channel) {
        const created = await actions.createChannel({
          name: trimmedName,
          description: description.trim() || null,
          categoryId: nextCategoryId,
          userLimit: parsedLimit,
          locked,
          transmitMode,
          isDefault
        });
        toast({ title: `Created ${created.name}`, variant: "success" });
      } else {
        await actions.updateChannel(channel.id, {
          name: trimmedName,
          description: description.trim() || null,
          userLimit: parsedLimit,
          transmitMode,
          isDefault
        });
        if ((channel.categoryId ?? null) !== nextCategoryId) {
          await actions.moveChannel(channel.id, { categoryId: nextCategoryId });
        }
        if (channel.locked !== locked) {
          await actions.setLocked(channel.id, locked);
        }
        toast({ title: "Channel updated", variant: "success" });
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
            <DialogTitle>{isEdit ? "Edit channel" : "New channel"}</DialogTitle>
            <DialogDescription>
              Voice channel access is controlled by rank/department rules — set those from the
              channel's access rules.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {error ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save the channel</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            <Field required>
              <FieldLabel>Name</FieldLabel>
              <FieldControl>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Dispatch"
                  maxLength={80}
                  autoFocus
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
                  placeholder="Primary patrol dispatch net"
                  maxLength={500}
                  rows={2}
                />
              </FieldControl>
            </Field>

            <Field>
              <FieldLabel>Category</FieldLabel>
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger>
                  <SelectValue placeholder="No category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_CATEGORY}>No category</SelectItem>
                  {categories.map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel>When two people talk at once</FieldLabel>
              <Select
                value={transmitMode}
                onValueChange={(value) => setTransmitMode(value as RadioTransmitMode)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {radioTransmitModes.map((mode) => (
                    <SelectItem key={mode} value={mode}>
                      {radioTransmitModeLabels[mode]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>{radioTransmitModeDescriptions[transmitMode]}</FieldDescription>
            </Field>

            <Field error={limitInvalid ? "Enter a number between 1 and 1000." : undefined}>
              <FieldLabel>User limit</FieldLabel>
              <FieldControl>
                <Input
                  value={userLimit}
                  onChange={(event) => setUserLimit(event.target.value)}
                  placeholder="10"
                  inputMode="numeric"
                  maxLength={4}
                />
              </FieldControl>
              <FieldDescription>Leave empty for no limit. Staff always bypass the cap.</FieldDescription>
            </Field>

            <label className="flex items-center justify-between gap-4">
              <span className="text-sm">
                <span className="font-medium">Locked</span>
                <span className="block text-muted-foreground">
                  Only staff can join a locked channel.
                </span>
              </span>
              <Switch checked={locked} onCheckedChange={setLocked} />
            </label>

            <label className="flex items-center justify-between gap-4">
              <span className="text-sm">
                <span className="font-medium">Default channel</span>
                <span className="block text-muted-foreground">
                  The channel highlighted first for members.
                </span>
              </span>
              <Switch checked={isDefault} onCheckedChange={setIsDefault} />
            </label>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting} disabled={!trimmedName || limitInvalid}>
              {isEdit ? "Save changes" : "Create channel"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
