import { useState } from "react";
import { UserPlus } from "lucide-react";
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
} from "@openten8/ui";

import { useInviteMember } from "../../lib/members";
import { errorMessage } from "@openten8/api-client";

interface InviteMemberDialogProps {
}

/** Invites an existing platform account to the community by Roblox username. */
export function InviteMemberDialog({}: InviteMemberDialogProps) {
  const { toast } = useToast();
  const invite = useInviteMember();
  const [open, setOpen] = useState(false);
  const [robloxUsername, setRobloxUsername] = useState("");
  const [notes, setNotes] = useState("");
  const [usernameError, setUsernameError] = useState<string | undefined>(undefined);

  function reset() {
    setRobloxUsername("");
    setNotes("");
    setUsernameError(undefined);
    invite.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = robloxUsername.trim();
    if (!trimmed) {
      setUsernameError("Enter a Roblox username.");
      return;
    }
    setUsernameError(undefined);

    invite.mutate(
      {
        robloxUsername: trimmed,
        notes: notes.trim() || undefined
      },
      {
        onSuccess: (member) => {
          toast({ title: `Invited ${member.displayName ?? member.account.displayName}`, variant: "success" });
          handleOpenChange(false);
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <UserPlus aria-hidden />
          Invite member
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>Invite a member</DialogTitle>
              <DialogDescription>
                Invite a player by their Roblox username. They must have signed in to OpenTen8 at least once, and
                will join as an active member right away.
              </DialogDescription>
            </DialogHeader>

            {invite.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't send invite</AlertTitle>
                <AlertDescription>{errorMessage(invite.error)}</AlertDescription>
              </Alert>
            ) : null}

            <Field required error={usernameError}>
              <FieldLabel>Roblox username</FieldLabel>
              <FieldControl>
                <Input
                  value={robloxUsername}
                  onChange={(event) => setRobloxUsername(event.target.value)}
                  placeholder="builderman"
                  autoFocus
                  maxLength={80}
                  required
                />
              </FieldControl>
              <FieldDescription>Must match someone who's signed in with Roblox.</FieldDescription>
            </Field>

            <Field>
              <FieldLabel>Notes</FieldLabel>
              <FieldControl>
                <Textarea
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  rows={3}
                  maxLength={5000}
                  placeholder="Referred by Sgt. Vance. Prior LSP experience on another server."
                />
              </FieldControl>
            </Field>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={invite.isPending}>
                Cancel
              </Button>
              <Button type="submit" loading={invite.isPending}>
                Send invite
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
