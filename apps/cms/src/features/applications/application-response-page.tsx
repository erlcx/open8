import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardTitle,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Textarea,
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
import { BackLink } from "../../components/back-link";
import { usePageTitle } from "../../lib/use-page-title";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { MemberAvatar } from "../members/member-avatar";
import { FieldValueDisplay } from "../records/field-value-display";
import { AcceptDialog } from "./accept-dialog";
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
  // The rest of the form's queue, so a decision can move straight on to the next one waiting.
  const queue = useApplicationResponses({ formId: query.data?.form.id });
  const nextResponseId =
    undecidedResponses(queue.data ?? []).find(
      (candidate) => candidate.id !== responseId && candidate.applicant.id !== viewer.accountId
    )?.id ?? null;
  const isOwn = query.data?.response.applicant.id === viewer.accountId;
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

  const { response, form, canReview } = query.data;

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={<BackLink to={`/applications/${formRef}`}>{form.title}</BackLink>}
        icon={
          <MemberAvatar account={response.applicant} name={response.applicant.displayName} size="xl" />
        }
        title={response.applicant.displayName}
        description={[response.applicant.robloxUsername, `Applied ${formatDate(response.submittedAt)}`]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <Badge variant={responseStatusBadge[response.status]}>{responseStatusLabel[response.status]}</Badge>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Stack gap="lg" className="order-2 lg:order-none">
          <AnswersCard data={query.data} />
          <ReviewActivity
            key={responseId}
            responseId={responseId}
            data={query.data}
            canAddNote={canReview && !isOwn}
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
    </Stack>
  );
}

function AnswersCard({ data }: { data: ApplicationResponseDetail }) {
  const fields = [...data.form.fields].sort((a, b) => a.position - b.position);
  return (
    <Card className="p-5">
      {fields.length === 0 ? (
        <p className="text-sm text-muted-foreground">This form had no questions.</p>
      ) : (
        <dl className="flex max-w-prose flex-col gap-5">
          {fields.map((field) => (
            <div key={field.id}>
              <dt className="text-label">{field.label}</dt>
              <dd className="mt-0.5 break-words text-base leading-[26px]">
                <AnswerValue field={field} value={data.response.values[field.key]} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}

function AnswerValue({ field, value }: { field: FieldDefinition; value: unknown }) {
  // The table's version cuts long text off.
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
          You can read this application but not decide it.
        </p>
      </Card>
    );
  }

  if (!inFlight) {
    return (
      <Card className="h-fit p-5">
        <Stack gap="md">
          <p className="text-sm">
            {responseStatusLabel[status]}
            {data.response.decidedAt ? ` on ${formatDate(data.response.decidedAt)}` : ""}
          </p>
          {nextResponseId ? (
            <Button variant="secondary" onClick={goToNext}>
              Next application
            </Button>
          ) : null}
        </Stack>
      </Card>
    );
  }

  function moveTo(next: string) {
    if (next !== "under_review" && next !== "interview") return;
    setStatus.mutate(
      { status: next },
      { onError: (error) => toast({ title: errorMessage(error), variant: "destructive" }) }
    );
  }

  return (
    <Card className="h-fit p-5">
      <Stack gap="md">
        <CardTitle>Decision</CardTitle>
        <div className="grid grid-cols-2 gap-2">
          <AcceptDialog
            responseId={responseId}
            form={data.form}
            canAssignRank={data.canAssignRank}
            applicantName={data.response.applicant.displayName}
            onDecided={goToNext}
          />
          <DenyDialog
            responseId={responseId}
            applicantName={data.response.applicant.displayName}
            onDecided={goToNext}
          />
        </div>
        <Field>
          <FieldLabel>Not decided yet</FieldLabel>
          <Select value={status} onValueChange={moveTo} disabled={setStatus.isPending}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {/* Where it starts. It can't be put back there. */}
              {status === "submitted" ? <SelectItem value="submitted">Submitted</SelectItem> : null}
              <SelectItem value="under_review">Under review</SelectItem>
              <SelectItem value="interview">Interview</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {nextResponseId ? (
          <p className="text-[13px] text-muted-foreground">
            After you decide, the next application to this form opens.
          </p>
        ) : null}
      </Stack>
    </Card>
  );
}

function DenyDialog({
  responseId,
  applicantName,
  onDecided
}: {
  responseId: string;
  applicantName: string;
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
        toast({ title: `Denied ${applicantName}`, variant: "success" });
        handleOpenChange(false);
        onDecided();
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="secondary">Deny</Button>
      </DialogTrigger>
      <DialogContent>
        <Stack gap="md">
          <DialogHeader>
            <DialogTitle>Deny {applicantName}?</DialogTitle>
            <DialogDescription>The reason is kept with the application for staff.</DialogDescription>
          </DialogHeader>

          {deny.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't deny the application</AlertTitle>
              <AlertDescription>{errorMessage(deny.error)}</AlertDescription>
            </Alert>
          ) : null}

          <Field>
            <FieldLabel>Reason</FieldLabel>
            <FieldControl>
              <Textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={2}
                maxLength={1000}
                placeholder="Under the minimum age. Can apply again in March."
              />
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

function ReviewActivity({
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
        <CardTitle>Staff notes and activity</CardTitle>

        {canAddNote ? (
          <form onSubmit={handleAddNote} className="flex flex-col items-end gap-2">
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              maxLength={5000}
              placeholder="An FTO vouched for them."
              aria-label="Note"
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              loading={addNote.isPending}
              disabled={!note.trim()}
            >
              Add note
            </Button>
          </form>
        ) : null}

        {data.events.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing yet.</p>
        ) : (
          <ul className="-mx-5 -mb-5 divide-y divide-border border-t border-border text-sm">
            {data.events.map((event) => (
              <li key={event.id} className="flex gap-3 px-5 py-3">
                {event.actor ? (
                  <MemberAvatar account={event.actor} name={event.actor.displayName} />
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <span>
                      {event.actor ? <span className="font-semibold">{event.actor.displayName}</span> : null}{" "}
                      <span className="text-muted-foreground">{eventTypeLabel[event.type]}</span>
                    </span>
                    <span className="text-[13px] text-muted-foreground">{formatDateTime(event.createdAt)}</span>
                  </div>
                  {event.body ? <p className="whitespace-pre-wrap break-words">{event.body}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Stack>
    </Card>
  );
}
