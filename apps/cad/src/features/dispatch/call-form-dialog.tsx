import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  Alert,
  AlertDescription,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { api, type CallRow } from "../../lib/api";
import { useCallPriorities } from "../../lib/cad-options";
import { CallTypeInput } from "../board/call-type-input";
import { useRefreshBoard } from "../board/use-board-actions";

/** Change what an open call says. New ones are typed in on the board itself. */
export function CallFormDialog({ call, onClose }: { call: CallRow; onClose: () => void }) {
  const refresh = useRefreshBoard();
  const priorities = useCallPriorities();
  const [type, setType] = useState(call.type);
  const [priority, setPriority] = useState(call.priority);
  const [description, setDescription] = useState(call.description);
  const [location, setLocation] = useState(call.location ?? "");
  const [postal, setPostal] = useState(call.postal ?? "");
  const [plate, setPlate] = useState(call.plate ?? "");

  const save = useMutation({
    mutationFn: () =>
      api.updateCall(call.id, {
        type: type.trim(),
        priority,
        description: description.trim(),
        location: location.trim() || null,
        postal: postal.trim() || null,
        plate: plate.trim() || null
      }),
    onSuccess: () => {
      refresh();
      onClose();
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Edit call #{call.callNumber}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (type.trim()) save.mutate();
          }}
        >
          {save.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{errorMessage(save.error)}</AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field required>
              <FieldLabel>Type</FieldLabel>
              <FieldControl>
                <CallTypeInput value={type} onValueChange={setType} placeholder="Traffic stop" required />
              </FieldControl>
            </Field>
            <Field required>
              <FieldLabel>Priority</FieldLabel>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {priorities.offeredWith(call.priority).map(({ key, label, removed }) => (
                    <SelectItem key={key} value={key}>
                      {removed ? label : `${priorities.position(key) + 1}, ${label}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field>
            <FieldLabel>Place</FieldLabel>
            <FieldControl>
              <Input
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="Liberty Gas, Freedom Avenue"
                maxLength={240}
              />
            </FieldControl>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>Postal</FieldLabel>
              <FieldControl>
                <Input
                  value={postal}
                  onChange={(event) => setPostal(event.target.value)}
                  placeholder="218"
                  maxLength={40}
                />
              </FieldControl>
            </Field>
            <Field>
              <FieldLabel>Plate</FieldLabel>
              <FieldControl>
                <Input
                  value={plate}
                  onChange={(event) => setPlate(event.target.value.toUpperCase())}
                  placeholder="XFL809"
                  maxLength={20}
                />
              </FieldControl>
            </Field>
          </div>
          <Field>
            <FieldLabel>Note</FieldLabel>
            <FieldControl>
              <Textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Caller heard three shots."
                rows={3}
                maxLength={2000}
              />
            </FieldControl>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending} disabled={!type.trim()}>
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
