import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardTitle,
  DepartmentPlate,
  ErrorState,
  Forbidden,
  LoadingState,
  PageHeader,
  Stack,
  Textarea,
  useToast
} from "@open8/ui";
import { errorMessage, isForbidden } from "@open8/api-client";

import { BackLink } from "../../components/back-link";
import type { ApplicationResponseDetail, FieldDefinition } from "../../lib/api";
import {
  useAddApplicationNote,
  useApplicationResponse,
  useApplicationResponses,
  useSetApplicationStatus
} from "../../lib/applications";
import { formatDate, formatDateTime } from "../../lib/format";
import { usePageTitle } from "../../lib/use-page-title";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { MemberAvatar } from "../members/member-avatar";
import { statusLabel } from "../members/member-status";
import { FieldValueDisplay } from "../records/field-value-display";
import {
  eventSentence,
  isResponseInFlight,
  responseStatusBadge,
  responseStatusLabel,
  undecidedResponses,
  waitingFor
} from "./application-meta";
import { AcceptDialog, DenyDialog, InterviewDialog } from "./decision-dialogs";

export function ApplicationResponsePage() {
  const { viewer } = useCommunityContext();
  const { responseId = "" } = useParams<{ responseId: string }>();
  const query = useApplicationResponse(responseId);
  usePageTitle(query.data && `${query.data.response.applicant.displayName}, ${query.data.form.title}`);

  if (!viewer.canReadApplications || (query.isError && isForbidden(query.error))) {
    return (
      <Forbidden
        requiredPermission="cms.applications.read"
        description="You don't have permission to see this application."
      />
    );
  }
  if (query.isPending) {
    return <LoadingState label="Loading application…" />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }
  return <Review key={responseId} data={query.data} />;
}

function Review({ data }: { data: ApplicationResponseDetail }) {
  const { viewer } = useCommunityContext();
  const { response, form, canReview } = data;
  const { applicant } = response;
  const isOwn = applicant.id === viewer.accountId;

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={<BackLink to="/applications">Applications</BackLink>}
        icon={<MemberAvatar account={applicant} name={applicant.displayName} size="xl" />}
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {applicant.displayName}
            {response.status === "submitted" ? null : (
              <Badge variant={responseStatusBadge[response.status]} className="font-sans">
                {responseStatusLabel[response.status]}
              </Badge>
            )}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-5">
            {applicant.robloxUsername ? (
              <span>
                Roblox{" "}
                <a
                  href={`https://www.roblox.com/users/${applicant.robloxUserId}/profile`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-sm text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {applicant.robloxUsername}
                </a>
              </span>
            ) : null}
            <Link
              to={`/applications/${form.slug}`}
              className="rounded-sm underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {form.title}
            </Link>
            <span>
              Applied {formatDate(response.submittedAt)}
              {isResponseInFlight(response.status) ? `, waiting ${waitingFor(response.submittedAt).toLowerCase()}` : ""}
            </span>
          </span>
        }
      />

      {applicant.membership ? <Standing membership={applicant.membership} /> : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Answers data={data} />
        <Stack gap="lg" className="lg:row-span-2">
          <Decision data={data} isOwn={isOwn} />
          <EarlierApplications applicantId={applicant.id} currentId={response.id} />
        </Stack>
        <ReviewActivity data={data} canAddNote={canReview && !isOwn} />
      </div>
    </Stack>
  );
}

/** What the applicant is here already. Being banned matters most, so it's said before the answers. */
function Standing({
  membership
}: {
  membership: NonNullable<ApplicationResponseDetail["response"]["applicant"]["membership"]>;
}) {
  const link = (
    <Link to={`/members/${membership.slug}`} className="text-foreground underline underline-offset-2">
      See their page
    </Link>
  );
  if (membership.status === "active") {
    return (
      <p className="text-sm text-muted-foreground">
        They're a member already. {link}
      </p>
    );
  }
  return (
    <Alert variant="warning">
      <AlertDescription>
        They were {statusLabel[membership.status].toLowerCase()} here. {link}
      </AlertDescription>
    </Alert>
  );
}

function Answers({ data }: { data: ApplicationResponseDetail }) {
  const fields = [...data.form.fields].sort((a, b) => a.position - b.position);
  return (
    <Card className="p-5">
      {fields.length === 0 ? (
        <p className="text-sm text-muted-foreground">This form had no questions.</p>
      ) : (
        <dl className="flex max-w-prose flex-col gap-6">
          {fields.map((field) => (
            <div key={field.id}>
              <dt className="text-sm text-muted-foreground">{field.label}</dt>
              <dd className="mt-1 break-words text-base leading-[26px]">
                <Answer field={field} value={data.response.values[field.key]} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}

function Answer({ field, value }: { field: FieldDefinition; value: unknown }) {
  // The table's version cuts long text off.
  if (field.type === "text" && typeof value === "string" && value.length > 0) {
    return <span className="whitespace-pre-wrap">{value}</span>;
  }
  return <FieldValueDisplay field={field} value={value} />;
}

function Decision({ data, isOwn }: { data: ApplicationResponseDetail; isOwn: boolean }) {
  const { viewer } = useCommunityContext();
  const { toast } = useToast();
  const navigate = useNavigate();
  const setStatus = useSetApplicationStatus(data.response.id);
  const { status, decidedAt, applicantMessage } = data.response;
  const inFlight = isResponseInFlight(status);
  // Everyone still waiting, on any form, so a decision can go straight on to the next.
  const queue = useApplicationResponses({}, { enabled: data.canReview });
  const next = undecidedResponses(queue.data ?? []).find(
    (candidate) => candidate.id !== data.response.id && candidate.applicant.id !== viewer.accountId
  );
  const goToNext = () =>
    navigate(next ? `/applications/${next.form.id}/responses/${next.id}` : "/applications");

  const message = applicantMessage ? (
    <div className="border-t border-border pt-4 text-sm">
      <p className="text-muted-foreground">Your message to them</p>
      <p className="mt-1 whitespace-pre-wrap break-words">{applicantMessage}</p>
    </div>
  ) : null;

  let content: ReactNode;
  if (!inFlight) {
    content = (
      <>
        <p className="text-sm">
          {responseStatusLabel[status]}
          {decidedAt ? ` on ${formatDate(decidedAt)}` : ""}
        </p>
        {data.canReview && next ? (
          <Button variant="secondary" onClick={goToNext}>
            Next application
          </Button>
        ) : null}
      </>
    );
  } else if (isOwn || !data.canReview) {
    content = (
      <p className="text-sm text-muted-foreground">
        {isOwn
          ? "This is your own application, so someone else has to decide it."
          : "You can read this application but not decide it."}
      </p>
    );
  } else {
    content = (
      <>
        <div className="grid grid-cols-2 gap-2">
          <AcceptDialog data={data} onDecided={goToNext} />
          <DenyDialog data={data} onDecided={goToNext} />
        </div>
        <InterviewDialog data={data} />
        {status === "submitted" ? (
          <Button
            variant="ghost"
            loading={setStatus.isPending}
            onClick={() =>
              setStatus.mutate(
                { status: "under_review" },
                {
                  onSuccess: () => toast({ title: "Marked as under review", variant: "success" }),
                  onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
                }
              )
            }
          >
            Mark as under review
          </Button>
        ) : null}
      </>
    );
  }

  return (
    <Card className="grid gap-3 p-5">
      <CardTitle>Decision</CardTitle>
      {content}
      {message}
    </Card>
  );
}

/** What else this person applied for, as far as the viewer may see it. */
function EarlierApplications({ applicantId, currentId }: { applicantId: string; currentId: string }) {
  const query = useApplicationResponses({ applicantId });
  const others = (query.data ?? []).filter((response) => response.id !== currentId);
  if (others.length === 0) return null;
  return (
    <Card>
      <CardTitle className="px-5 pb-3 pt-5">Other applications</CardTitle>
      <ul className="divide-y divide-border border-t border-border text-sm">
        {others.map((response) => (
          <li key={response.id} className="px-5 py-2.5">
            <span className="flex flex-wrap items-center gap-x-2">
              <Link
                to={`/applications/${response.form.id}/responses/${response.id}`}
                className="rounded-sm font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {response.form.title}
              </Link>
              {response.form.targetDepartment ? <DepartmentPlate department={response.form.targetDepartment} /> : null}
            </span>
            <span className="text-muted-foreground">
              {responseStatusLabel[response.status]} {formatDate(response.decidedAt ?? response.submittedAt)}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ReviewActivity({ data, canAddNote }: { data: ApplicationResponseDetail; canAddNote: boolean }) {
  const { toast } = useToast();
  const addNote = useAddApplicationNote(data.response.id);
  const [note, setNote] = useState("");
  useUnsavedChanges(note.trim() !== "");

  function handleAddNote(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = note.trim();
    if (!trimmed) return;
    addNote.mutate(trimmed, {
      onSuccess: () => {
        setNote("");
        toast({ title: "Note added", variant: "success" });
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  if (!canAddNote && data.events.length === 0) return null;
  return (
    <Card>
      <div className="grid gap-3 p-5">
        <div>
          <CardTitle>Staff notes</CardTitle>
          <p className="text-sm text-muted-foreground">The applicant never sees these.</p>
        </div>
        {canAddNote ? (
          <form onSubmit={handleAddNote} className="flex flex-col items-end gap-2">
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              maxLength={5000}
              placeholder="An FTO vouched for them."
              aria-label="Note for staff"
            />
            <Button type="submit" variant="secondary" size="sm" loading={addNote.isPending} disabled={!note.trim()}>
              Add note
            </Button>
          </form>
        ) : null}
      </div>
      {data.events.length > 0 ? (
        <ul className="divide-y divide-border border-t border-border text-sm">
          {data.events.map((event) => (
            <li key={event.id} className="flex flex-col gap-x-6 px-5 py-3 sm:flex-row sm:justify-between">
              <div className="min-w-0">
                {event.actor ? (
                  <p>
                    <span className="font-semibold">{event.actor.displayName}</span> {eventSentence(event)}
                  </p>
                ) : null}
                {event.body ? <p className="whitespace-pre-wrap break-words">{event.body}</p> : null}
              </div>
              <time dateTime={event.createdAt} className="shrink-0 text-muted-foreground">
                {formatDateTime(event.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
