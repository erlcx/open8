import { Button, cn, StatusIndicator } from "@open8/ui";
import type { OwnWarning, StaffWarning } from "@open8/types";

import { TextDialog } from "../../components/text-dialog";
import { formatDate } from "../../lib/format";
import { useAnswerAppeal, useWithdrawWarning } from "../../lib/warnings";

export const pointsText = (points: number) =>
  points === 0 ? "No points" : points === 1 ? "1 point" : `${points} points`;

/** Someone's total against the community's limit, which staff should notice once it's reached. */
export function PointTotal({ points, limit }: { points: number; limit: number | null }) {
  if (limit !== null && points >= limit) {
    return <StatusIndicator tone="away" label={`At the limit with ${pointsText(points)}`} />;
  }
  return (
    <span className="text-sm text-muted-foreground">
      {limit === null ? pointsText(points) : `${points} of ${pointsText(limit)}`}
    </span>
  );
}

function stateText({ state, expiresOn }: OwnWarning, withdrawnBy?: string | null) {
  if (state === "withdrawn") return withdrawnBy ? `Withdrawn by ${withdrawnBy}` : "Withdrawn";
  if (!expiresOn) return "Never runs out";
  return `${state === "expired" ? "Counted" : "Counts"} until ${formatDate(expiresOn)}`;
}

/** What a warning says: why, how much it counts, and any appeal. `staff` adds who did what. */
export function WarningText({ warning, staff }: { warning: OwnWarning; staff?: StaffWarning }) {
  const { appeal } = warning;
  const facts = [
    pointsText(warning.points),
    `Given by ${staff ? (staff.givenBy ?? "someone who's gone") : "staff"} on ${formatDate(warning.createdAt)}`,
    stateText(warning, staff?.withdrawnBy)
  ];
  return (
    <div className="grid min-w-0 gap-1 text-sm">
      <p className={cn("whitespace-pre-wrap break-words", warning.state !== "counts" && "text-muted-foreground")}>
        {warning.reason}
      </p>
      <p className="text-[13px] leading-[18px] text-muted-foreground">{facts.join(" · ")}</p>
      {appeal ? (
        <div className="mt-2 grid gap-2">
          <Quote title={`${staff ? "Appeal" : "Your appeal"}, ${formatDate(appeal.sentAt)}`} text={appeal.text} />
          {appeal.outcome === "waiting" ? (
            staff ? null : (
              <p className="text-[13px] text-muted-foreground">Waiting for staff to answer.</p>
            )
          ) : (
            <Quote
              title={`${appeal.outcome === "accepted" ? "Accepted" : "Turned down"}${
                staff?.answeredBy ? ` by ${staff.answeredBy}` : ""
              }`}
              text={appeal.answer}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}

function Quote({ title, text }: { title: string; text: string | null }) {
  return (
    <div>
      <p className="text-[13px] font-semibold leading-[18px]">{title}</p>
      {text ? <p className="whitespace-pre-wrap break-words text-muted-foreground">{text}</p> : null}
    </div>
  );
}

/** What the viewer can do about a warning: answer its appeal, or withdraw it. */
export function WarningActions({ warning }: { warning: StaffWarning }) {
  const { id, canManage, appeal, state, member } = warning;
  const accept = useAnswerAppeal(id, "accept");
  const deny = useAnswerAppeal(id, "deny");
  const withdraw = useWithdrawWarning(id);
  if (!canManage) return null;

  if (appeal?.outcome === "waiting") {
    return (
      <div className="flex shrink-0 gap-2">
        <TextDialog
          trigger={
            <Button size="sm" variant="secondary">
              Accept
            </Button>
          }
          title={`Accept ${member.name}'s appeal?`}
          description="The warning is withdrawn, and they're told."
          label="Message to them"
          placeholder="We checked the clip and you're right. Sorry about that."
          maxLength={1000}
          mutation={accept}
          problem="Couldn't accept the appeal"
          submit="Accept"
        />
        <TextDialog
          trigger={
            <Button size="sm" variant="secondary">
              Turn down
            </Button>
          }
          title={`Turn down ${member.name}'s appeal?`}
          description="The warning stays, and they can't appeal it again."
          label="Answer to them"
          placeholder="Two people saw it happen, and it's on video."
          maxLength={1000}
          required
          mutation={deny}
          problem="Couldn't turn down the appeal"
          submit="Turn down"
        />
      </div>
    );
  }
  if (state === "withdrawn") return null;
  return (
    <TextDialog
      trigger={
        <Button size="sm" variant="ghost" className="-ml-3 shrink-0 self-start sm:ml-0">
          Withdraw
        </Button>
      }
      title={`Withdraw ${member.name}'s warning?`}
      description="It stops counting but stays on the list. The reason goes in the activity log, not to them."
      label="Reason"
      placeholder="Given to the wrong person."
      maxLength={500}
      required
      mutation={withdraw}
      problem="Couldn't withdraw the warning"
      submit="Withdraw"
    />
  );
}
