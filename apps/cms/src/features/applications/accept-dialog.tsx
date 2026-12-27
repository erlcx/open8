import { useState } from "react";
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
  RankInsignia,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Textarea,
  useToast
} from "@open8/ui";

import type { ApplicationFormDetail } from "../../lib/api";
import { useAcceptApplication } from "../../lib/applications";
import { useRanks } from "../../lib/ranks";
import { errorMessage } from "@open8/api-client";

interface AcceptDialogProps {
  responseId: string;
  form: ApplicationFormDetail;
  canAssignRank: boolean;
  applicantName: string;
  /** Where to go once the decision lands (the next application, or the list). */
  onDecided?: () => void;
}

const NO_RANK = "__none__";

/**
 * Accept an application. For department forms this also assigns the target
 * department and (optionally) a starting rank; community forms just admit the
 * applicant to the community.
 */
export function AcceptDialog({
  responseId,
  form,
  canAssignRank,
  applicantName,
  onDecided
}: AcceptDialogProps) {
  const { toast } = useToast();
  const accept = useAcceptApplication(responseId);
  const isDepartment = form.kind === "department";
  const ranks = useRanks(form.targetDepartmentId ?? undefined, { enabled: canAssignRank });
  // Highest rank first, so the last one is where new people start.
  const entryRankId = ranks.data?.at(-1)?.id;

  const [open, setOpen] = useState(false);
  const [chosenRankId, setChosenRankId] = useState<string | null>(null);
  const rankId = chosenRankId ?? entryRankId ?? NO_RANK;
  const [reason, setReason] = useState("");

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setChosenRankId(null);
      setReason("");
      accept.reset();
    }
  }

  function handleAccept() {
    accept.mutate(
      {
        rankId: canAssignRank && rankId !== NO_RANK ? rankId : undefined,
        reason: reason.trim() || null
      },
      {
        onSuccess: () => {
          toast({ title: `Accepted ${applicantName}`, variant: "success" });
          handleOpenChange(false);
          onDecided?.();
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>Accept</Button>
      </DialogTrigger>
      <DialogContent>
        <Stack gap="md">
          <DialogHeader>
            <DialogTitle>Accept {applicantName}?</DialogTitle>
            <DialogDescription>
              {isDepartment
                ? canAssignRank
                  ? "They join this form's department with the rank you choose."
                  : "They join this form's department. Someone who manages its members can give them a rank."
                : "They become a member of the community right away."}
            </DialogDescription>
          </DialogHeader>

          {accept.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't accept the application</AlertTitle>
              <AlertDescription>{errorMessage(accept.error)}</AlertDescription>
            </Alert>
          ) : null}

          {canAssignRank ? (
            <Field>
              <FieldLabel>Starting rank</FieldLabel>
              <Select value={rankId} onValueChange={setChosenRankId} disabled={!ranks.isSuccess}>
                {/* The chosen one has nothing to line up with. */}
                <SelectTrigger className="[&_span[aria-hidden]]:hidden">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_RANK}>No rank</SelectItem>
                  {(ranks.data ?? []).map((rank) => (
                    <SelectItem key={rank.id} value={rank.id}>
                      <span className="flex min-w-0 items-center gap-2">
                        {ranks.data?.some((other) => other.iconUrl) ? <RankInsignia src={rank.iconUrl} /> : null}
                        <span className="truncate">{rank.name}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                {ranks.isError
                  ? `Couldn't load the ranks, so they'd join without one. ${errorMessage(ranks.error)}`
                  : "You can change their rank later from the department."}
              </FieldDescription>
            </Field>
          ) : null}

          <Field>
            <FieldLabel>Note</FieldLabel>
            <FieldControl>
              <Textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={2}
                maxLength={1000}
                placeholder="Good interview. Start with FTO ride-alongs."
              />
            </FieldControl>
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={accept.isPending}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleAccept}
              loading={accept.isPending}
              disabled={canAssignRank && ranks.isPending}
            >
              Accept application
            </Button>
          </DialogFooter>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}
