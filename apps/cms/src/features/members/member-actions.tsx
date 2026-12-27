import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldControl,
  FieldLabel,
  IconButton,
  Textarea,
  useToast
} from "@openten8/ui";
import type { MemberStatus } from "@openten8/types";

import { useChangeMemberStatus } from "../../lib/members";
import { errorMessage } from "@openten8/api-client";
import { statusActions, type StatusActionMeta } from "./member-status";

interface MemberActionsMenuProps {
  membershipId: string;
  status: MemberStatus;
  /** Display name shown in the confirmation dialog. */
  memberName: string;
}

/**
 * Status-change menu for a single member. Offers only the transitions the
 * backend allows for the current status, and asks for a reason where the
 * action is destructive. All changes go through the real member API.
 */
export function MemberActionsMenu({
  membershipId,
  status,
  memberName
}: MemberActionsMenuProps) {
  const { toast } = useToast();
  const mutation = useChangeMemberStatus(membershipId);
  const [pending, setPending] = useState<StatusActionMeta | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | undefined>(undefined);

  // `requireReason` named the intent but nothing enforced it, so bans and
  // removals landed in the audit log with no reason at all — the one field that
  // makes the entry worth keeping.
  const reasonMissing = reason.trim().length === 0;

  const actions = statusActions[status];
  if (actions.length === 0) {
    return null;
  }

  function run(action: StatusActionMeta, reasonValue?: string) {
    mutation.mutate(
      { action: action.action, reason: reasonValue?.trim() || undefined },
      {
        onSuccess: () => {
          toast({ title: `${memberName} was ${action.pastTense}`, variant: "success" });
          closeDialog();
        },
        onError: (error) => {
          // The reason dialog shows its own inline error; for the immediate
          // (no-dialog) actions, surface the rejection as a toast.
          if (!action.requireReason) {
            toast({ title: errorMessage(error), variant: "destructive" });
          }
        }
      }
    );
  }

  function onSelect(action: StatusActionMeta) {
    if (action.requireReason) {
      setReason("");
      setReasonError(undefined);
      setPending(action);
      return;
    }
    run(action);
  }

  function submitReason() {
    if (!pending) return;
    if (reasonMissing) {
      setReasonError("Enter a reason — it's recorded in the audit log.");
      return;
    }
    setReasonError(undefined);
    run(pending, reason);
  }

  function closeDialog() {
    setPending(null);
    setReason("");
    setReasonError(undefined);
    mutation.reset();
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label={`Actions for ${memberName}`} size="sm" loading={mutation.isPending && !pending}>
            <MoreHorizontal />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {actions.map((action) => (
            <DropdownMenuItem
              key={action.action}
              destructive={action.destructive}
              onSelect={(event) => {
                event.preventDefault();
                onSelect(action);
              }}
            >
              {action.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={pending !== null} onOpenChange={(open) => (open ? undefined : closeDialog())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {pending?.label} {memberName}?
            </DialogTitle>
            <DialogDescription>
              {pending?.destructive
                ? "This changes the member's access immediately. Add a reason for the audit log."
                : "Add a reason for the audit log."}
            </DialogDescription>
          </DialogHeader>

          {mutation.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't update member</AlertTitle>
              <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
            </Alert>
          ) : null}

          <Field required error={reasonError}>
            <FieldLabel>Reason</FieldLabel>
            <FieldControl>
              <Textarea
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  if (reasonError) setReasonError(undefined);
                }}
                rows={3}
                maxLength={500}
                placeholder="Repeated no-shows after two written warnings."
                autoFocus
                required
              />
            </FieldControl>
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeDialog} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={pending?.destructive ? "destructive" : "primary"}
              loading={mutation.isPending}
              disabled={reasonMissing}
              onClick={submitReason}
            >
              {pending?.label}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
