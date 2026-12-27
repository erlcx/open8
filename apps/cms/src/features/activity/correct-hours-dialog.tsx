import { useState, type FormEvent } from "react";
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
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  LoadingState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";
import type { HoursBreakdown } from "@open8/types";

import { useCorrectHours, useHoursBreakdown, useMemberActivity } from "../../lib/activity";
import { addDays, today } from "../../lib/days";
import { formatDay, formatMinutes } from "../../lib/format";
import { useCommunityContext } from "../communities/community-layout";

export interface HoursToCorrect {
  member: { id: string; name: string };
  /** The day to start from. */
  day: string;
}

/** Add time to someone's hours or take some off, next to what they're made of. */
export function CorrectHoursDialog({ target, onClose }: { target: HoursToCorrect | null; onClose: () => void }) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Correct {target?.member.name}'s hours</DialogTitle>
          <DialogDescription>
            For when they forgot to go on or off duty. They see the new total, not the reason.
          </DialogDescription>
        </DialogHeader>
        {/* Inside the content, so it starts fresh each time. */}
        {target ? <CorrectHoursForm {...target} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

type Problems = Partial<Record<"day" | "time" | "reason", string>>;

function CorrectHoursForm({ member, day: startDay, onClose }: HoursToCorrect & { onClose: () => void }) {
  const { community } = useCommunityContext();
  const { toast } = useToast();
  const activity = useMemberActivity(member.id);
  const correct = useCorrectHours(member.id);
  const now = today(community.timezone);
  const [day, setDay] = useState(startDay);
  const [direction, setDirection] = useState("add");
  const [hours, setHours] = useState("");
  const [minutes, setMinutes] = useState("");
  const [chosenDepartment, setDepartment] = useState<string>();
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<Problems>({});

  if (activity.isPending) return <LoadingState label="Loading hours…" />;
  if (activity.isError) {
    return <ErrorState description={errorMessage(activity.error)} onRetry={() => activity.refetch()} />;
  }

  const places = activity.data.correctIn;
  const department = places.find((place) => place?.id === chosenDepartment) ?? places[0] ?? null;
  const fix = (key: keyof Problems) => setProblems(({ [key]: _, ...rest }) => rest);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const whole = [hours, minutes].every((value) => /^\d*$/.test(value.trim()));
    const total = Number(hours) * 60 + Number(minutes);
    const found: Problems = {};
    if (!day || day > now) found.day = "Choose today or an earlier day.";
    if (!whole || total < 1 || total > 24 * 60) found.time = "Enter how long, up to 24 hours.";
    if (!reason.trim()) found.reason = "Say why.";
    setProblems(found);
    if (Object.keys(found).length > 0) {
      const form = event.currentTarget;
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    correct.mutate(
      {
        day,
        minutes: direction === "add" ? total : -total,
        reason: reason.trim(),
        departmentId: department?.id ?? null
      },
      {
        onSuccess: () => {
          toast({ title: `Corrected ${member.name}'s hours`, variant: "success" });
          onClose();
        }
      }
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {day ? <Breakdown membershipId={member.id} day={day} /> : null}

      {correct.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't correct the hours</AlertTitle>
          <AlertDescription>{errorMessage(correct.error)}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field required error={problems.day}>
          <FieldLabel>Day</FieldLabel>
          <FieldControl>
            <Input
              type="date"
              value={day}
              min={addDays(now, -365)}
              max={now}
              onChange={(event) => {
                setDay(event.target.value);
                fix("day");
              }}
              required
            />
          </FieldControl>
        </Field>
        {places.length > 1 ? (
          <Field>
            <FieldLabel>Department</FieldLabel>
            <Select value={department?.id} onValueChange={setDepartment}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {places.map((place) =>
                  place ? (
                    <SelectItem key={place.id} value={place.id}>
                      {place.name}
                    </SelectItem>
                  ) : null
                )}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel>Change</FieldLabel>
          <Select value={direction} onValueChange={setDirection}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="add">Add time</SelectItem>
              <SelectItem value="remove">Take time off</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field required error={problems.time}>
          <FieldLabel>Time</FieldLabel>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <FieldControl>
              <Input
                value={hours}
                onChange={(event) => {
                  setHours(event.target.value);
                  fix("time");
                }}
                inputMode="numeric"
                maxLength={2}
                placeholder="1"
                aria-label="Hours"
              />
            </FieldControl>
            h
            <Input
              value={minutes}
              onChange={(event) => {
                setMinutes(event.target.value);
                fix("time");
              }}
              inputMode="numeric"
              maxLength={4}
              placeholder="30"
              aria-label="Minutes"
            />
            m
          </div>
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
            rows={2}
            maxLength={500}
            placeholder="Left the game at 21:30 but stayed on duty overnight."
            required
          />
        </FieldControl>
      </Field>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={correct.isPending}>
          Correct hours
        </Button>
      </DialogFooter>
    </form>
  );
}

/** The sessions and earlier corrections in the week of a day. */
function Breakdown({ membershipId, day }: { membershipId: string; day: string }) {
  const { community } = useCommunityContext();
  const query = useHoursBreakdown(membershipId, day);
  if (query.isPending) return <LoadingState label="Loading their week…" />;
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  const time = (moment: string) =>
    new Date(moment).toLocaleTimeString(undefined, {
      timeZone: community.timezone,
      hour: "numeric",
      minute: "2-digit"
    });
  const rows = [
    ...query.data.sessions.map((session) => ({
      ...session,
      key: `${session.day}-${session.from}`,
      text: `${time(session.from)} to ${session.to ? time(session.to) : "now"}`,
      amount: formatMinutes(session.minutes)
    })),
    ...query.data.corrections.map((correction) => ({
      ...correction,
      key: correction.id,
      text: `Corrected${correction.by ? ` by ${correction.by}` : ""}${correction.reason ? `: ${correction.reason}` : ""}`,
      amount: signedMinutes(correction.minutes)
    }))
  ].sort((a, b) => a.day.localeCompare(b.day));

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">They weren't on duty in this week.</p>;
  }
  return (
    <ul
      aria-label="Their week"
      className="scrollbar-thin max-h-48 divide-y divide-border overflow-y-auto rounded-lg bg-background px-4 text-sm"
    >
      {rows.map((row) => (
        <li key={row.key} className="flex items-baseline gap-3 py-2">
          <span className="w-14 shrink-0 font-semibold">{formatDay(row.day)}</span>
          <span className="min-w-0 flex-1 break-words text-muted-foreground">
            {row.text}
            {row.department ? <DepartmentPlate department={row.department} className="ml-2" /> : null}
          </span>
          <span className="shrink-0 tabular-nums">{row.amount}</span>
        </li>
      ))}
    </ul>
  );
}

const signedMinutes = (minutes: HoursBreakdown["corrections"][number]["minutes"]) =>
  `${minutes < 0 ? "−" : "+"}${formatMinutes(Math.abs(minutes))}`;
