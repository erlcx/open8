import { useState, type ReactNode } from "react";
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
  Textarea,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { ApplicationResponseDetail } from "../../lib/api";
import { useAcceptApplication, useDenyApplication, useSetApplicationStatus } from "../../lib/applications";
import { RankField, usePlacement } from "../members/placement";

interface DecisionProps {
  data: ApplicationResponseDetail;
  /** Where to go once it's decided: the next application, or the list. */
  onDecided: () => void;
}

/** The text somebody typed, or nothing at all: an empty message isn't one. */
const written = (text: string) => text.trim() || undefined;

/**
 * Accept someone. For a department's form they also join the department, at the lowest rank the
 * reviewer may give unless they pick another.
 */
export function AcceptDialog({ data, onDecided }: DecisionProps) {
  const { toast } = useToast();
  const { applicant } = data.response;
  const accept = useAcceptApplication(data.response.id);
  const dialog = useDecisionDialog(accept.reset);
  const placement = usePlacement({ departmentId: data.canAssignRank ? data.form.targetDepartmentId : null });

  function submit() {
    accept.mutate(
      {
        rankId: placement.rankId ?? undefined,
        message: written(dialog.message),
        reason: written(dialog.note)
      },
      {
        onSuccess: () => {
          toast({ title: `Accepted ${applicant.displayName}`, variant: "success" });
          dialog.setOpen(false);
          onDecided();
        }
      }
    );
  }

  return (
    <DecisionDialog
      state={dialog}
      trigger={<Button>Accept</Button>}
      title={`Accept ${applicant.displayName}?`}
      description={
        data.form.kind !== "department"
          ? "They become a member right away."
          : data.canAssignRank
            ? "They join the department right away with this rank."
            : "They join the department right away. Someone who manages its members can give them a rank."
      }
      error={accept.error && { title: "Couldn't accept the application", text: errorMessage(accept.error) }}
      data={data}
      messagePlaceholder="Welcome! Your first patrol is Friday at 8 PM."
      note={{ label: "Note for staff", placeholder: "Good interview. Start with FTO ride-alongs." }}
      submit={
        <Button type="button" onClick={submit} loading={accept.isPending} disabled={!placement.ready}>
          Accept
        </Button>
      }
    >
      <RankField placement={placement} label="Starting rank" />
    </DecisionDialog>
  );
}

export function DenyDialog({ data, onDecided }: DecisionProps) {
  const { toast } = useToast();
  const { applicant } = data.response;
  const deny = useDenyApplication(data.response.id);
  const dialog = useDecisionDialog(deny.reset);

  function submit() {
    deny.mutate(
      { message: written(dialog.message), reason: written(dialog.note) },
      {
        onSuccess: () => {
          toast({ title: `Denied ${applicant.displayName}`, variant: "success" });
          dialog.setOpen(false);
          onDecided();
        }
      }
    );
  }

  return (
    <DecisionDialog
      state={dialog}
      trigger={<Button variant="secondary">Deny</Button>}
      title={`Deny ${applicant.displayName}?`}
      description="They're told the answer is no, with your message if you write one."
      error={deny.error && { title: "Couldn't deny the application", text: errorMessage(deny.error) }}
      data={data}
      messagePlaceholder="Thanks for applying. You can try again in March."
      note={{ label: "Reason for staff", placeholder: "Short answers, and no patrol experience." }}
      submit={
        <Button type="button" variant="destructive" onClick={submit} loading={deny.isPending}>
          Deny
        </Button>
      }
    />
  );
}

/** Ask someone to an interview, or write to them again about the one they were asked to. */
export function InterviewDialog({ data }: { data: ApplicationResponseDetail }) {
  const { toast } = useToast();
  const { applicant, status } = data.response;
  const invite = useSetApplicationStatus(data.response.id);
  const dialog = useDecisionDialog(invite.reset);
  const again = status === "interview";
  const label = again ? "Message about the interview" : "Invite to interview";

  function submit() {
    invite.mutate(
      { status: "interview", message: written(dialog.message) },
      {
        onSuccess: () => {
          toast({
            title: again ? `Message sent to ${applicant.displayName}` : `Invited ${applicant.displayName} to interview`,
            variant: "success"
          });
          dialog.setOpen(false);
        }
      }
    );
  }

  return (
    <DecisionDialog
      state={dialog}
      trigger={<Button variant="secondary">{label}</Button>}
      title={again ? `Message ${applicant.displayName}` : `Invite ${applicant.displayName} to interview?`}
      description="Say when and where, like a time and a voice channel."
      error={invite.error && { title: "Couldn't send it", text: errorMessage(invite.error) }}
      data={data}
      messagePlaceholder="Can you join the Interviews channel on Saturday at 6 PM?"
      submit={
        <Button
          type="button"
          onClick={submit}
          loading={invite.isPending}
          disabled={again && !written(dialog.message)}
        >
          {again ? "Send message" : "Invite to interview"}
        </Button>
      }
    />
  );
}

function useDecisionDialog(reset: () => void) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [note, setNote] = useState("");
  return {
    open,
    message,
    setMessage,
    note,
    setNote,
    setOpen(next: boolean) {
      setOpen(next);
      if (next) return;
      setMessage("");
      setNote("");
      reset();
    }
  };
}

function DecisionDialog({
  state,
  trigger,
  title,
  description,
  error,
  data,
  messagePlaceholder,
  note,
  submit,
  children
}: {
  state: ReturnType<typeof useDecisionDialog>;
  trigger: ReactNode;
  title: string;
  description: string;
  error: { title: string; text: string } | null;
  data: ApplicationResponseDetail;
  messagePlaceholder: string;
  /** What staff keep to themselves. */
  note?: { label: string; placeholder: string };
  submit: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Dialog open={state.open} onOpenChange={state.setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {error ? (
          <Alert variant="destructive">
            <AlertTitle>{error.title}</AlertTitle>
            <AlertDescription>{error.text}</AlertDescription>
          </Alert>
        ) : null}

        {children}

        <Field>
          <FieldLabel>Message to the applicant</FieldLabel>
          <FieldControl>
            <Textarea
              value={state.message}
              onChange={(event) => state.setMessage(event.target.value)}
              rows={3}
              maxLength={1000}
              placeholder={messagePlaceholder}
            />
          </FieldControl>
          <FieldDescription>
            {data.response.applicant.hasDiscord
              ? "They'll get this on Discord and here."
              : "They'll see this when they next open the site."}
          </FieldDescription>
        </Field>

        {note ? (
          <Field className="border-t border-border pt-4">
            <FieldLabel>{note.label}</FieldLabel>
            <FieldControl>
              <Textarea
                value={state.note}
                onChange={(event) => state.setNote(event.target.value)}
                rows={2}
                maxLength={1000}
                placeholder={note.placeholder}
              />
            </FieldControl>
            <FieldDescription>The applicant never sees this.</FieldDescription>
          </Field>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => state.setOpen(false)}>
            Cancel
          </Button>
          {submit}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
