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
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  LoadingState,
  PersonAvatar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { addDays, today } from "../../lib/days";
import { useGiveWarning, useWarnablePeople } from "../../lib/warnings";
import { useCommunityContext } from "../communities/community-layout";

interface Recipient {
  id: string;
  name: string;
}

/** Give someone a warning. Without a `member`, the first question is who. */
export function GiveWarningDialog({ member }: { member?: Recipient }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {member ? (
          <Button size="sm" variant="secondary">
            Give a warning
          </Button>
        ) : (
          <Button>Give a warning</Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{member ? `Give ${member.name} a warning` : "Give a warning"}</DialogTitle>
          <DialogDescription>
            They're told, and can appeal it once. They don't see who gave it.
          </DialogDescription>
        </DialogHeader>
        {/* Inside the content, so it starts empty each time. */}
        <GiveWarningForm member={member} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

const COMMUNITY = "community";
const PERIODS = [30, 60, 90];
const UNTIL = "until";
const ALWAYS = "always";

type Problems = Partial<Record<"member" | "points" | "reason" | "until", string>>;

function GiveWarningForm({ member, onClose }: { member?: Recipient; onClose: () => void }) {
  const { community } = useCommunityContext();
  const { toast } = useToast();
  const query = useWarnablePeople({ enabled: true });
  const give = useGiveWarning();
  const [memberId, setMemberId] = useState(member?.id ?? "");
  const [chosenSubject, setSubject] = useState<string>();
  const [points, setPoints] = useState("1");
  const [reason, setReason] = useState("");
  const [period, setPeriod] = useState(String(PERIODS[0]));
  const [until, setUntil] = useState("");
  const [problems, setProblems] = useState<Problems>({});

  if (query.isPending) return <LoadingState label="Loading members…" />;
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  const { people, departments } = query.data;
  const person = people.find(({ id }) => id === memberId);
  const subjects = person
    ? [
        ...(person.about.includes(null) ? [{ value: COMMUNITY, label: "The whole community" }] : []),
        ...departments
          .filter(({ id }) => person.about.includes(id))
          .map(({ id, name }) => ({ value: id, label: name }))
      ]
    : [];
  const subject = (subjects.find(({ value }) => value === chosenSubject) ?? subjects[0])?.value;
  const now = today(community.timezone);

  const fix = (key: keyof Problems) => setProblems(({ [key]: _, ...rest }) => rest);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found: Problems = {};
    if (!person || !subject) found.member = "Choose who it's for.";
    if (!/^\d+$/.test(points.trim()) || Number(points) > 100) found.points = "Use a whole number from 0 to 100.";
    if (!reason.trim()) found.reason = "Say what happened.";
    if (period === UNTIL && (!until || until < now)) found.until = "Choose today or a later day.";
    setProblems(found);
    if (Object.keys(found).length > 0 || !person) {
      const form = event.currentTarget;
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }

    give.mutate(
      {
        membershipId: person.id,
        departmentId: subject === COMMUNITY ? null : subject!,
        points: Number(points),
        reason: reason.trim(),
        expiresOn: period === ALWAYS ? null : period === UNTIL ? until : addDays(now, Number(period))
      },
      {
        onSuccess: () => {
          toast({ title: `${person.name} got a warning`, variant: "success" });
          onClose();
        }
      }
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {give.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't give the warning</AlertTitle>
          <AlertDescription>{errorMessage(give.error)}</AlertDescription>
        </Alert>
      ) : null}

      {member ? null : (
        <Field required error={problems.member}>
          <FieldLabel>Member</FieldLabel>
          <Combobox
            options={people.map(({ id, name, imageUrl }) => ({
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
            emptyText="Nobody you can warn has that name."
          />
        </Field>
      )}

      {subjects.length > 1 ? (
        <Field>
          <FieldLabel>About</FieldLabel>
          <Select value={subject} onValueChange={(value) => value && setSubject(value)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {subjects.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : null}

      <Field required error={problems.reason}>
        <FieldLabel>What happened</FieldLabel>
        <FieldControl>
          <Textarea
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              fix("reason");
            }}
            rows={3}
            maxLength={2000}
            placeholder="Rammed another unit during a pursuit on Main St."
            required
          />
        </FieldControl>
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field required error={problems.points}>
          <FieldLabel>Points</FieldLabel>
          <FieldControl>
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={100}
              step={1}
              value={points}
              onChange={(event) => {
                setPoints(event.target.value);
                fix("points");
              }}
              required
            />
          </FieldControl>
        </Field>
        <Field>
          <FieldLabel>Counts for</FieldLabel>
          <Select value={period} onValueChange={(value) => value && setPeriod(value)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERIODS.map((days) => (
                <SelectItem key={days} value={String(days)}>
                  {days} days
                </SelectItem>
              ))}
              <SelectItem value={UNTIL}>Until a day you choose</SelectItem>
              <SelectItem value={ALWAYS}>Always</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>

      {period === UNTIL ? (
        <Field required error={problems.until}>
          <FieldLabel>Last day</FieldLabel>
          <FieldControl>
            <Input
              type="date"
              min={now}
              value={until}
              onChange={(event) => {
                setUntil(event.target.value);
                fix("until");
              }}
              required
            />
          </FieldControl>
        </Field>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={give.isPending}>
          Give warning
        </Button>
      </DialogFooter>
    </form>
  );
}
