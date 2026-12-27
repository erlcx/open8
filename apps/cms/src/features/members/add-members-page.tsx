import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardTitle,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  LoadingState,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Textarea
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { BackLink } from "../../components/back-link";
import { CopyInput } from "../../components/copy-input";
import type { AddMembersResult } from "../../lib/api";
import { useDepartments } from "../../lib/departments";
import { joinUrl, useAddMembers, useCreateJoinLink } from "../../lib/joining";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { InvitedLists } from "./invited-view";
import { DepartmentField, RankField, usePlacement, type Placement } from "./placement";

export function AddMembersPage() {
  const { viewer } = useCommunityContext();
  const [params] = useSearchParams();
  const ref = params.get("department");
  // A link here can name the department. Its id has to be known before the form starts from it.
  const departments = useDepartments({ enabled: viewer.canManageMembers && viewer.canReadDepartments });

  if (!viewer.canManageMembers) {
    return (
      <Forbidden
        requiredPermission="cms.members.manage"
        description="You don't have permission to add members."
      />
    );
  }

  return (
    <Stack gap="lg" className="max-w-3xl">
      <PageHeader breadcrumb={<BackLink to="/members">Members</BackLink>} title="Add members" />
      {departments.isLoading ? (
        <LoadingState label="Loading departments…" />
      ) : (
        <AddMembers departmentId={departments.data?.find(({ slug, id }) => slug === ref || id === ref)?.id ?? null} />
      )}
      <InvitedLists />
    </Stack>
  );
}

function AddMembers({ departmentId }: { departmentId: string | null }) {
  const { viewer } = useCommunityContext();
  const placement = usePlacement({ departmentId });

  return (
    <>
      {viewer.canReadDepartments ? (
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          <DepartmentField placement={placement} none="No department" />
          <RankField placement={placement} label="Starting rank" />
        </Card>
      ) : null}
      <ByUsername placement={placement} />
      <ByLink placement={placement} />
    </>
  );
}

/** "@Kai, rosa\nRosa" → ["Kai", "rosa"]. */
function parseNames(text: string) {
  const names = text
    .split(/[\s,;]+/)
    .map((name) => name.replace(/^@/, ""))
    .filter(Boolean);
  return [...new Map(names.map((name) => [name.toLowerCase(), name])).values()];
}

const MAX_NAMES = 100;

function ByUsername({ placement }: { placement: Placement }) {
  const add = useAddMembers();
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const names = parseNames(text);
  useUnsavedChanges(names.length > 0);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const wrong = names.filter((name) => !/^\w{3,20}$/.test(name));
    const problem =
      names.length === 0
        ? "Enter at least one Roblox username."
        : wrong.length > 0
          ? `${wrong.join(", ")} can't be a Roblox username. They have 3 to 20 letters, numbers or underscores.`
          : names.length > MAX_NAMES
            ? `That's ${names.length} names. Add up to ${MAX_NAMES} at a time.`
            : undefined;
    setError(problem);
    if (problem) return;

    add.mutate(
      { robloxUsernames: names, departmentId: placement.departmentId, rankId: placement.rankId },
      // The names that didn't work stay, to be fixed or tried again.
      { onSuccess: ({ problems }) => setText(problems.map(({ robloxUsername }) => robloxUsername).join("\n")) }
    );
  }

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <CardTitle>Add by Roblox username</CardTitle>
        {add.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't add them</AlertTitle>
            <AlertDescription>{errorMessage(add.error)}</AlertDescription>
          </Alert>
        ) : null}
        {add.data ? <AddResult result={add.data} /> : null}
        <Field error={error}>
          <FieldLabel>Roblox usernames</FieldLabel>
          <FieldControl>
            <Textarea
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setError(undefined);
              }}
              rows={4}
              placeholder={"RosaLindgren44\nDiegoPetrov"}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
            />
          </FieldControl>
          <FieldDescription>
            One per line, or with commas between. They're added now if they've signed in here before, and the first time
            they sign in if not.
          </FieldDescription>
        </Field>
        <Button type="submit" className="justify-self-start" loading={add.isPending} disabled={!placement.ready}>
          {names.length > 1 ? `Add ${names.length} members` : "Add member"}
        </Button>
      </form>
    </Card>
  );
}

/** What happened to each name. */
function AddResult({ result }: { result: AddMembersResult }) {
  const rows = [
    ...result.problems.map(({ robloxUsername, message }) => ({ name: robloxUsername, text: message, bad: true })),
    ...result.added.map(({ name }) => ({ name, text: "Added", bad: false })),
    ...result.pending.map((name) => ({ name, text: "Waiting for them to sign in", bad: false }))
  ];
  return (
    <ul role="status" className="divide-y divide-border rounded border border-border text-sm">
      {rows.map(({ name, text, bad }) => (
        <li key={name} className="flex flex-wrap justify-between gap-x-4 px-3 py-2">
          <span className="break-all font-semibold">{name}</span>
          <span className={bad ? "text-destructive" : "text-muted-foreground"}>{text}</span>
        </li>
      ))}
    </ul>
  );
}

const NEVER = "never";
const NO_LIMIT = "none";

function ByLink({ placement }: { placement: Placement }) {
  const { community, viewer } = useCommunityContext();
  const create = useCreateJoinLink();
  const [days, setDays] = useState("7");
  const [uses, setUses] = useState("25");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    create.mutate({
      departmentId: placement.departmentId,
      rankId: placement.rankId,
      expiresInDays: days === NEVER ? null : Number(days),
      maxUses: uses === NO_LIMIT ? null : Number(uses)
    });
  }

  return (
    <Card className="p-5">
      <form onSubmit={submit} className="grid gap-4">
        <div>
          <CardTitle>Make a join link</CardTitle>
          <p className="text-sm text-muted-foreground">
            Anyone who opens it and signs in with Roblox joins {community.name}
            {placement.departmentId ? " in the department and rank above" : ""}.{" "}
            {viewer.canUpdate ? (
              <Link to="/settings/joining" className="underline underline-offset-2 hover:text-foreground">
                Other ways to join
              </Link>
            ) : null}
          </p>
        </div>
        {create.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't make the link</AlertTitle>
            <AlertDescription>{errorMessage(create.error)}</AlertDescription>
          </Alert>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel>Works for</FieldLabel>
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">1 day</SelectItem>
                <SelectItem value="7">7 days</SelectItem>
                <SelectItem value="30">30 days</SelectItem>
                <SelectItem value={NEVER}>Always</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>How many people can use it</FieldLabel>
            <Select value={uses} onValueChange={setUses}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="10">10 people</SelectItem>
                <SelectItem value="25">25 people</SelectItem>
                <SelectItem value="50">50 people</SelectItem>
                <SelectItem value={NO_LIMIT}>No limit</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
        <Button
          type="submit"
          variant="secondary"
          className="justify-self-start"
          loading={create.isPending}
          disabled={!placement.ready}
        >
          Make link
        </Button>
        {create.data ? (
          <Field>
            <FieldLabel>Your new link</FieldLabel>
            <CopyInput value={joinUrl(create.data.code)} name="Link" />
          </Field>
        ) : null}
      </form>
    </Card>
  );
}
