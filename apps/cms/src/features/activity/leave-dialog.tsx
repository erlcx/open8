import { useState, type FormEvent } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Combobox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  PersonAvatar,
  Textarea,
  useToast,
  type ButtonProps
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { useAddLeave, useHours } from "../../lib/activity";
import { addDays, today } from "../../lib/days";
import { useCommunityContext } from "../communities/community-layout";

/** Who the leave is for: the reader, a member, or someone still to be chosen. */
type LeaveFor = "me" | "choose" | { id: string; name: string };

/** Ask for leave, or put someone on it. */
export function LeaveDialog({ who, size }: { who: LeaveFor; size?: ButtonProps["size"] }) {
  const [open, setOpen] = useState(false);
  const label = who === "me" ? "Ask for leave" : who === "choose" ? "Put someone on leave" : "Put on leave";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size={size} variant={who === "choose" ? "primary" : "secondary"}>
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{typeof who === "object" ? `Put ${who.name} on leave` : label}</DialogTitle>
          <DialogDescription>
            {who === "me"
              ? "Staff answer it. Once it's approved, no duty hours are asked of you on those days."
              : "They're told. No duty hours are asked of them on those days."}
          </DialogDescription>
        </DialogHeader>
        {/* Inside the content, so it starts empty each time. */}
        <LeaveForm who={who} label={label} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

type Problems = Partial<Record<"member" | "startsOn" | "endsOn" | "reason", string>>;

function LeaveForm({ who, label, onClose }: { who: LeaveFor; label: string; onClose: () => void }) {
  const { community } = useCommunityContext();
  const { toast } = useToast();
  const add = useAddLeave();
  const people = useHours(undefined, { enabled: who === "choose" });
  const now = today(community.timezone);
  // People ask ahead. Staff may also write down leave that has already begun.
  const earliest = who === "me" ? now : addDays(now, -365);
  const [memberId, setMemberId] = useState("");
  const [startsOn, setStartsOn] = useState(now);
  const [endsOn, setEndsOn] = useState("");
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<Problems>({});
  const fix = (key: keyof Problems) => setProblems(({ [key]: _, ...rest }) => rest);

  const chosen = people.data?.members.find(({ member }) => member.id === memberId)?.member;
  const member = who === "me" ? null : who === "choose" ? chosen : who;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found: Problems = {};
    if (member === undefined) found.member = "Choose who it's for.";
    if (!startsOn || startsOn < earliest) {
      found.startsOn = who === "me" ? "Choose today or a later day." : "Choose a day in the past year or later.";
    }
    if (!endsOn || endsOn < startsOn) found.endsOn = "Choose the first day or a later one.";
    else if (endsOn > addDays(startsOn, 364)) found.endsOn = "Leave can be up to a year long.";
    if (!reason.trim()) found.reason = "Say why, in a few words.";
    setProblems(found);
    if (Object.keys(found).length > 0 || member === undefined) {
      const form = event.currentTarget;
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    add.mutate(
      { membershipId: member?.id ?? null, startsOn, endsOn, reason: reason.trim() },
      {
        onSuccess: () => {
          toast({ title: member ? `Put ${member.name} on leave` : "Leave request sent", variant: "success" });
          onClose();
        }
      }
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {add.isError ? (
        <Alert variant="destructive">
          <AlertTitle>{who === "me" ? "Couldn't ask for leave" : "Couldn't put them on leave"}</AlertTitle>
          <AlertDescription>{errorMessage(add.error)}</AlertDescription>
        </Alert>
      ) : null}

      {who === "choose" ? (
        <Field required error={problems.member}>
          <FieldLabel>Member</FieldLabel>
          <Combobox
            options={(people.data?.members ?? [])
              .filter(({ canManage }) => canManage)
              .map(({ member: { id, name, imageUrl } }) => ({
                value: id,
                label: name,
                icon: <PersonAvatar name={name} src={imageUrl} size="sm" />
              }))}
            value={memberId}
            onChange={(id) => {
              setMemberId(id);
              fix("member");
            }}
            placeholder="Choose a member"
            searchPlaceholder="Rosa Lindgren"
            emptyText={
              people.isPending
                ? "Loading members…"
                : people.isError
                  ? "Couldn't load the members."
                  : "Nobody below your rank has that name."
            }
          />
        </Field>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field required error={problems.startsOn}>
          <FieldLabel>First day</FieldLabel>
          <FieldControl>
            <Input
              type="date"
              min={earliest}
              value={startsOn}
              onChange={(event) => {
                setStartsOn(event.target.value);
                fix("startsOn");
              }}
              required
            />
          </FieldControl>
        </Field>
        <Field required error={problems.endsOn}>
          <FieldLabel>Last day</FieldLabel>
          <FieldControl>
            <Input
              type="date"
              min={startsOn || earliest}
              value={endsOn}
              onChange={(event) => {
                setEndsOn(event.target.value);
                fix("endsOn");
              }}
              required
            />
          </FieldControl>
        </Field>
      </div>

      <Field required error={problems.reason}>
        <FieldLabel>Reason</FieldLabel>
        <FieldControl>
          <Textarea
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              fix("reason");
            }}
            rows={3}
            maxLength={500}
            placeholder="Exams until the 15th."
            required
          />
        </FieldControl>
      </Field>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={add.isPending}>
          {label}
        </Button>
      </DialogFooter>
    </form>
  );
}
