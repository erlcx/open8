import { Button, useToast } from "@open8/ui";
import type { LeaveRequest } from "@open8/types";

import { TextDialog } from "../../components/text-dialog";
import { useAnswerLeave, useCancelLeave } from "../../lib/activity";
import { formatDays } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";

function statusText({ status, startsOn, endsOn }: LeaveRequest, today: string, decidedBy?: string | null) {
  if (status === "pending") return "Waiting for an answer";
  const by = decidedBy ? ` by ${decidedBy}` : "";
  if (status === "denied") return `Turned down${by}`;
  if (startsOn <= today && today <= endsOn) return by ? `On leave now, approved${by}` : "On leave now";
  if (endsOn < today) return by ? `Approved${by}` : null;
  return `Approved${by}`;
}

/** When, why, and what was answered. */
export function LeaveText({
  leave,
  today,
  decidedBy,
  listed = false
}: {
  leave: LeaveRequest;
  today: string;
  /** Only staff are told. */
  decidedBy?: string | null;
  /** In a list whose heading already says it's waiting. */
  listed?: boolean;
}) {
  const status = listed && leave.status === "pending" ? null : statusText(leave, today, decidedBy);
  return (
    <div className="grid min-w-0 gap-0.5 text-sm">
      <p className="flex flex-wrap items-center gap-x-3">
        <span className="font-semibold">{formatDays(leave.startsOn, leave.endsOn)}</span>
        {status ? <span className="text-muted-foreground">{status}</span> : null}
      </p>
      <p className="whitespace-pre-wrap break-words text-muted-foreground">{leave.reason}</p>
      {leave.answer ? (
        <p className="whitespace-pre-wrap break-words">
          <span className="font-semibold">Answer:</span> {leave.answer}
        </p>
      ) : null}
    </div>
  );
}

/** Approve or deny a request, for staff. */
export function AnswerLeave({ leave, name }: { leave: LeaveRequest; name: string }) {
  const approve = useAnswerLeave(leave.id, "approve");
  const deny = useAnswerLeave(leave.id, "deny");
  const days = formatDays(leave.startsOn, leave.endsOn);
  return (
    <div className="flex shrink-0 gap-2">
      <TextDialog
        trigger={
          <Button size="sm" variant="secondary">
            Approve
          </Button>
        }
        title={`Approve ${name}'s leave?`}
        description={`${days}. No duty hours are asked of them on those days, and they're told.`}
        label="Message to them"
        placeholder="Good luck with your exams!"
        maxLength={1000}
        mutation={approve}
        problem="Couldn't approve the leave"
        submit="Approve"
      />
      <TextDialog
        trigger={
          <Button size="sm" variant="secondary">
            Turn down
          </Button>
        }
        title={`Turn down ${name}'s leave?`}
        description={`${days}. Their duty hours stay the same, and they're told.`}
        label="Message to them"
        placeholder="We need you for the event on the 5th. Can you ask for the week after?"
        maxLength={1000}
        mutation={deny}
        problem="Couldn't turn down the leave"
        submit="Turn down"
      />
    </div>
  );
}

/** Take back a request, call off leave to come, or end leave that has begun. */
export function CancelLeave({ leave, today, name }: { leave: LeaveRequest; today: string; name?: string }) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const cancel = useCancelLeave();
  if (leave.status !== "pending" && (leave.status !== "approved" || leave.endsOn < today)) return null;

  const begun = leave.status === "approved" && leave.startsOn < today;
  const label = leave.status === "pending" ? "Take back" : begun ? "End leave" : "Cancel leave";
  const whose = name ? `${name}'s` : "your";
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="shrink-0"
        onClick={() =>
          confirm({
            title:
              leave.status === "pending"
                ? "Take back your request?"
                : begun
                  ? `End ${whose} leave today?`
                  : `Cancel ${whose} leave?`,
            description:
              leave.status === "pending"
                ? "Staff won't see it any more. You can ask again."
                : begun
                  ? "Duty hours are asked again from today. The days before still count as leave."
                  : "Duty hours are asked on those days as usual.",
            confirmLabel: label,
            onConfirm: async () => {
              await cancel.mutateAsync(leave.id);
              toast({
                title: leave.status === "pending" ? "Request taken back" : begun ? "Leave ended" : "Leave cancelled",
                variant: "success"
              });
            }
          })
        }
      >
        {label}
      </Button>
      {dialog}
    </>
  );
}
