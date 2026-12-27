import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { MessageSquarePlus, X } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  Card,
  DescriptionItem,
  DescriptionList,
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
  Forbidden,
  LoadingState,
  PageHeader,
  Stack,
  Textarea,
  Timeline,
  TimelineItem,
  useToast
} from "@open8/ui";

import type { ApplicationResponseDetail, FieldDefinition } from "../../lib/api";
import {
  useAddApplicationNote,
  useApplicationResponse,
  useApplicationResponses,
  useDenyApplication,
  useSetApplicationStatus
} from "../../lib/applications";
import { errorMessage, isForbidden } from "@open8/api-client";
import { formatDate, formatDateTime } from "../../lib/format";
import { usePageTitle } from "../../lib/use-page-title";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { MemberAvatar } from "../members/member-avatar";
import { FieldValueDisplay } from "../records/field-value-display";
import { AcceptDialog } from "./accept-dialog";
import { ApplicantIdentity } from "./applicant-identity";
import {
  eventTypeLabel,
  isResponseInFlight,
  responseStatusBadge,
  responseStatusLabel,
  undecidedResponses
} from "./application-meta";

export function ApplicationResponsePage() {
  const { viewer } = useCommunityContext();
  const { formRef = "", responseId = "" } = useParams<{ formRef: string; responseId: string }>();
  const query = useApplicationResponse(responseId);
  /*
    Deciding used to drop you back on the list to pick the next one by hand. Load
    the form's queue alongside the response so a decision can move straight to the
    next application still waiting — the queue is the thing you're working, not
    this one row.
  */
  const queue = useApplicationResponses({ formId: query.data?.form.id });
  const nextResponseId =
    undecidedResponses(queue.data ?? []).find(
      (candidate) => candidate.id !== responseId && candidate.applicant.id !== viewer.accountId
    )?.id ?? null;
  const isOwn = query.data?.response.applicant.id === viewer.accountId;
  usePageTitle(query.data && `${query.data.response.applicant.displayName}, ${query.data.form.title}`);

  if (!viewer.canReadApplications) {
    return (
      <Forbidden
        requiredPermission="cms.applications.read"
        description="You don't have permission to review applications."
      />
    );
  }

  return (
    <Stack gap="lg">
      {query.data ? (
        <PageHeader
          breadcrumb={
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbLink asChild>
                    <Link to="/applications">Applications</Link>
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbLink asChild>
                    <Link to={`/applications/${formRef}`}>
                      {query.data.form.title}
                    </Link>
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage>{query.data.response.applicant.displayName}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          }
          title={
            <span className="flex min-w-0 items-center gap-3">
              <MemberAvatar
                account={query.data.response.applicant}
                name={query.data.response.applicant.displayName}
                size="lg"
              />
              {query.data.response.applicant.displayName}
            </span>
          }
          description={
            query.data.response.applicant.robloxUsername
              ? `@${query.data.response.applicant.robloxUsername}`
              : undefined
          }
          actions={
            <Badge variant={responseStatusBadge[query.data.response.status]}>
              {responseStatusLabel[query.data.response.status]}
            </Badge>
          }
        />
      ) : null}

      {query.isPending ? (
        <LoadingState label="Loading application…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden requiredPermission="cms.applications.read" />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <Stack gap="lg">
            <AnswersCard data={query.data} />
            <ReviewTimeline
              key={responseId}
              responseId={responseId}
              data={query.data}
              canAddNote={query.data.canReview && !isOwn}
            />
          </Stack>
          <DecisionPanel
            responseId={responseId}
            formRef={formRef}
            data={query.data}
            isOwn={isOwn}
            nextResponseId={nextResponseId}
          />
        </div>
      )}
    </Stack>
  );
}

function AnswersCard({ data }: { data: ApplicationResponseDetail }) {
  const fields = [...data.form.fields].sort((a, b) => a.position - b.position);
  return (
    <Card className="p-5">
      <Stack gap="md">
        <h2 className="text-label">Answers</h2>
        {fields.length === 0 ? (
          <p className="text-sm text-muted-foreground">This form had no questions.</p>
        ) : (
          <DescriptionList>
            {fields.map((field) => (
              <DescriptionItem key={field.id} term={field.label}>
                <AnswerValue field={field} value={data.response.values[field.key]} />
              </DescriptionItem>
            ))}
          </DescriptionList>
        )}
      </Stack>
    </Card>
  );
}

function AnswerValue({ field, value }: { field: FieldDefinition; value: unknown }) {
  // Long text answers read better as wrapped paragraphs than the compact table cell.
  if (field.type === "text" && typeof value === "string" && value.length > 0) {
    return <span className="whitespace-pre-wrap">{value}</span>;
  }
  return <FieldValueDisplay field={field} value={value} />;
}

function DecisionPanel({
  responseId,
  formRef,
  data,
  isOwn,
  nextResponseId
}: {
  responseId: string;
  formRef: string;
  data: ApplicationResponseDetail;
  isOwn: boolean;
  nextResponseId: string | null;
}) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const setStatus = useSetApplicationStatus(responseId);
  const status = data.response.status;
  const inFlight = isResponseInFlight(status);
  const formPath = `/applications/${formRef}`;

  /** After a decision: on to the next application waiting, or back to the queue. */
  function goToNext() {
    navigate(nextResponseId ? `${formPath}/responses/${nextResponseId}` : formPath);
  }

  if (isOwn && inFlight) {
    return (
      <Card className="h-fit p-5">
        <p className="text-sm text-muted-foreground">
          This is your own application, so another reviewer has to decide it.
        </p>
      </Card>
    );
  }

  if (!data.canReview) {
    return (
      <Card className="h-fit p-5">
        <p className="text-sm text-muted-foreground">
          You can view this application but don't have permission to act on it.
        </p>
      </Card>
    );
  }

  if (!inFlight) {
    return (
      <Card className="h-fit p-5">
        <Stack gap="sm">
          <h2 className="text-label">Decision</h2>
          <p className="text-sm text-muted-foreground">
            This application is {responseStatusLabel[status].toLowerCase()}
            {data.response.decidedAt ? ` on ${formatDate(data.response.decidedAt)}` : ""}.
          </p>
          {nextResponseId ? (
            <Button variant="outline" size="sm" onClick={goToNext}>
              Next application
            </Button>
          ) : null}
        </Stack>
      </Card>
    );
  }

  function moveTo(next: "under_review" | "interview") {
    setStatus.mutate(
      { status: next },
      { onError: (error) => toast({ title: errorMessage(error), variant: "destructive" }) }
    );
  }

  return (
    <Card className="h-fit p-5">
      <Stack gap="md">
        <h2 className="text-label">Decision</h2>
        <Stack gap="sm">
          <AcceptDialog
            responseId={responseId}
            form={data.form}
            canAssignRank={data.canAssignRank}
            applicantName={data.response.applicant.displayName}
            onDecided={goToNext}
          />
          <DenyDialog responseId={responseId} onDecided={goToNext} />
          {nextResponseId ? (
            <p className="text-xs text-muted-foreground">
              Deciding moves you to the next application waiting on this form.
            </p>
          ) : null}
        </Stack>

        <div>
          <p className="text-label">Move to</p>
          <Stack gap="sm" className="mt-2">
            <Button
              variant="outline"
              size="sm"
              disabled={status === "under_review" || setStatus.isPending}
              onClick={() => moveTo("under_review")}
            >
              Under review
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={status === "interview" || setStatus.isPending}
              onClick={() => moveTo("interview")}
            >
              Interview
            </Button>
          </Stack>
        </div>
      </Stack>
    </Card>
  );
}

function DenyDialog({
  responseId,
  onDecided
}: {
  responseId: string;
  /** Where to go once the decision lands (the next application, or the list). */
  onDecided: () => void;
}) {
  const { toast } = useToast();
  const deny = useDenyApplication(responseId);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setReason("");
      deny.reset();
    }
  }

  function handleDeny() {
    deny.mutate(reason.trim() || undefined, {
      onSuccess: () => {
        toast({ title: "Application denied", variant: "success" });
        handleOpenChange(false);
        onDecided();
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <X aria-hidden />
          Deny
        </Button>
      </DialogTrigger>
      <DialogContent>
        <Stack gap="md">
          <DialogHeader>
            <DialogTitle>Deny this application?</DialogTitle>
            <DialogDescription>The applicant is not admitted. You can add a reason for the record.</DialogDescription>
          </DialogHeader>

          {deny.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't deny application</AlertTitle>
              <AlertDescription>{errorMessage(deny.error)}</AlertDescription>
            </Alert>
          ) : null}

          <Field>
            <FieldLabel>Reason</FieldLabel>
            <FieldControl>
              <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} maxLength={1000} />
            </FieldControl>
          </Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={deny.isPending}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={handleDeny} loading={deny.isPending}>
              Deny application
            </Button>
          </DialogFooter>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

function ReviewTimeline({
  responseId,
  data,
  canAddNote
}: {
  responseId: string;
  data: ApplicationResponseDetail;
  canAddNote: boolean;
}) {
  const { toast } = useToast();
  const addNote = useAddApplicationNote(responseId);
  const [note, setNote] = useState("");
  useUnsavedChanges(note.trim() !== "");

  function handleAddNote(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = note.trim();
    if (!trimmed) return;
    addNote.mutate(trimmed, {
      onSuccess: () => setNote(""),
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <Card className="p-5">
      <Stack gap="md">
        <h2 className="text-label">Review activity</h2>

        {canAddNote ? (
          <form onSubmit={handleAddNote}>
            <Stack gap="sm">
              <Textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                maxLength={5000}
                placeholder="Solid application — vouched for by an FTO."
                aria-label="Note"
              />
              <div className="flex justify-end">
                <Button type="submit" size="sm" loading={addNote.isPending} disabled={!note.trim()}>
                  <MessageSquarePlus aria-hidden />
                  Add note
                </Button>
              </div>
            </Stack>
          </form>
        ) : null}

        {data.events.length === 0 ? (
          /* Inside a card already — a bordered empty state here would be a box in
             a box, so this stays a plain line. */
          <p className="text-sm text-muted-foreground">
            No activity yet. Notes and decisions appear here.
          </p>
        ) : (
          <Timeline>
            {data.events.map((event, index) => (
              <TimelineItem
                key={event.id}
                last={index === data.events.length - 1}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge variant="neutral">{eventTypeLabel[event.type] ?? event.type}</Badge>
                    {event.actor ? (
                      <ApplicantIdentity
                        applicant={event.actor}
                        className="flex min-w-0 items-center gap-2 text-xs font-normal text-muted-foreground"
                      />
                    ) : (
                      <span className="text-xs font-normal text-muted-foreground">System</span>
                    )}
                  </span>
                }
                time={formatDateTime(event.createdAt)}
              >
                {event.body ? (
                  <span className="whitespace-pre-wrap text-foreground">{event.body}</span>
                ) : null}
              </TimelineItem>
            ))}
          </Timeline>
        )}
      </Stack>
    </Card>
  );
}
