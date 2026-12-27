import { useEffect, useState } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  DepartmentPlate,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useToast
} from "@open8/ui";
import type { RadioParticipant } from "@open8/types";

import { useRadioActions } from "../../../lib/actions";
import { errorMessage } from "@open8/api-client";
import type { RadioChannelNode } from "../../../lib/api";
import { usePresence } from "../presence-context";
import { ParticipantAvatar } from "../participant";

interface MoveMemberDialogProps {
  participant: RadioParticipant;
  channels: RadioChannelNode[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Move a connected member to another channel (radio.members.moderate). */
export function MoveMemberDialog({ participant, channels, open, onOpenChange }: MoveMemberDialogProps) {
  const actions = useRadioActions();
  const { toast } = useToast();
  const { byChannel } = usePresence();
  const [target, setTarget] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const destinations = channels.filter((channel) => channel.id !== participant.channelId);

  useEffect(() => {
    if (!open) return;
    setTarget("");
    setError(null);
  }, [open]);

  async function handleMove() {
    if (!target) return;
    setSubmitting(true);
    setError(null);
    try {
      await actions.moveMember(participant.membershipId, participant.channelId, target);
      toast({ title: `Moved ${participant.displayName}`, variant: "success" });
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
        <DialogHeader>
          <DialogTitle>Move a member</DialogTitle>
          <DialogDescription>
            They need to be allowed on the channel you move them to.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-4">
          {error ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't move them</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <div className="flex items-center gap-3 text-sm">
            <ParticipantAvatar participant={participant} isSpeaking={false} size="md" />
            {participant.callsign ? (
              <span className="text-callsign shrink-0">{participant.callsign}</span>
            ) : null}
            <span className="min-w-0 truncate">{participant.name}</span>
            {participant.department ? <DepartmentPlate department={participant.department} /> : null}
          </div>

          <Select value={target} onValueChange={setTarget}>
            <SelectTrigger>
              <SelectValue placeholder="Select a channel" />
            </SelectTrigger>
            <SelectContent>
              {destinations.map((channel) => {
                // Showing occupancy here saves moving someone into a channel that's full
                // or empty when you meant the busy one.
                const occupancy = (byChannel.get(channel.id) ?? []).length;
                return (
                  <SelectItem key={channel.id} value={channel.id}>
                    <span className="flex w-full items-center gap-2">
                      <span className="truncate">{channel.name}</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {occupancy}
                        {channel.userLimit != null ? `/${channel.userLimit}` : ""}
                      </span>
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" loading={submitting} disabled={!target} onClick={handleMove}>
            Move
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
