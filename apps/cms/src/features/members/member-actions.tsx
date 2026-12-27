import { useState, type ReactNode } from "react";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  FieldControl,
  FieldLabel,
  IconButton,
  Textarea,
  useToast
} from "@open8/ui";
import type { MemberStatus } from "@open8/types";

import { useChangeMemberStatus } from "../../lib/members";
import { errorMessage } from "@open8/api-client";
import { statusActions, type StatusActionMeta } from "./member-status";

interface MemberActionsMenuProps {
  membershipId: string;
  status: MemberStatus;
  /** Display name shown in the confirmation dialog. */
  memberName: string;
  /** Leaves out the status changes: nobody can suspend the owner. */
  fixedStatus?: boolean;
  /** Other things to do with them, above the status changes. */
  children?: ReactNode;
}

/**
 * What can be done with one member. Offers only the status changes the API allows from the one
 * they have, and asks for a reason where it's destructive.
 */
export function MemberActionsMenu({
  membershipId,
  status,
  memberName,
  fixedStatus = false,
  children
}: MemberActionsMenuProps) {
  const { toast } = useToast();
  const mutation = useChangeMemberStatus(membershipId);
  const [pending, setPending] = useState<StatusActionMeta | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | undefined>(undefined);

  const reasonMissing = reason.trim().length === 0;

  const actions = fixedStatus ? [] : statusActions[status];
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
      setReasonError("Enter a reason.");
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
          {children ? (
            <>
              {children}
              {actions.length > 0 ? <DropdownMenuSeparator /> : null}
            </>
          ) : null}
          {actions.map((action) => (
            <DropdownMenuItem
              key={action.action}
              destructive={action.destructive}
              onSelect={() => onSelect(action)}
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
              {pending?.consequence} The reason goes in their history.
            </DialogDescription>
          </DialogHeader>

          {mutation.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't do that</AlertTitle>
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
