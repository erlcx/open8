import { Link, useNavigate, useParams } from "react-router-dom";
import { Inbox, Trash2 } from "lucide-react";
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
  Combobox,
  EmptyState,
  ErrorState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SegmentedControl,
  SegmentedControlItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast
} from "@open8/ui";
import type { ApplicationFormStatus } from "@open8/types";

import type { ApplicationFormDetail } from "../../lib/api";
import {
  useApplicationForm,
  useApplicationResponses,
  useDeleteApplicationForm,
  useUpdateApplicationForm
} from "../../lib/applications";
import { useDatasets } from "../../lib/datasets";
import { useDepartments } from "../../lib/departments";
import { errorMessage, isForbidden } from "@open8/api-client";
import { formatDate } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { useSearchParamState } from "../../lib/use-search-param";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { FieldsEditor } from "../records/fields-editor";
import { ApplicantIdentity } from "./applicant-identity";
import {
  formKindLabel,
  formStatusBadge,
  formStatusLabel,
  responseStatusBadge,
  responseStatusLabel
} from "./application-meta";
import { applicationResponseStatuses, type ApplicationResponseStatus } from "@open8/types";

export function ApplicationFormPage() {
  const { viewer } = useCommunityContext();
  const { formRef = "" } = useParams<{ formRef: string }>();
  const query = useApplicationForm(formRef);
  usePageTitle(query.data?.title);
  const [tab, setTab] = useSearchParamState("tab", "responses");

  if (!viewer.canReadApplications) {
    return (
      <Forbidden
        requiredPermission="cms.applications.read"
        description="You don't have permission to view this community's applications."
      />
    );
  }

  return (
    <Stack gap="lg">
      {query.data ? (
        <PageHeader
          eyebrow={
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbLink asChild>
                    <Link to="/applications">Applications</Link>
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage>{`${formKindLabel[query.data.kind]} form`}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          }
          title={query.data.title}
          description={query.data.description ?? undefined}
          actions={<Badge variant={formStatusBadge[query.data.status]}>{formStatusLabel[query.data.status]}</Badge>}
        />
      ) : null}

      {query.isPending ? (
        <LoadingState label="Loading form…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden requiredPermission="cms.applications.read" />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="responses">Responses</TabsTrigger>
            <TabsTrigger value="questions">Questions</TabsTrigger>
            {(query.data.canEdit ?? false) ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
          </TabsList>

          <TabsContent value="responses">
            <ResponsesTab formId={query.data.id} formRef={formRef} />
          </TabsContent>

          <TabsContent value="questions">
            <Stack gap="md">
              {(query.data.canEdit ?? false) && query.data.status !== "draft" ? (
                <Alert>
                  <AlertTitle>This form is {formStatusLabel[query.data.status].toLowerCase()}</AlertTitle>
                  <AlertDescription>
                    Editing questions changes the form people are filling in. Close it first if you want to revise it.
                  </AlertDescription>
                </Alert>
              ) : null}
              <ApplicationQuestions formRef={formRef} form={query.data} />
            </Stack>
          </TabsContent>

          {/* `forceMount`: the settings form holds an unsaved draft in local state,
              and Radix unmounts inactive tab content. */}
          {(query.data.canEdit ?? false) ? (
            <TabsContent value="settings" forceMount className="data-[state=inactive]:hidden">
              <SettingsTab formRef={formRef} form={query.data} />
            </TabsContent>
          ) : null}
        </Tabs>
      )}
    </Stack>
  );
}

function ApplicationQuestions({
  formRef,
  form
}: {
  formRef: string;
  form: ApplicationFormDetail;
}) {
  const datasets = useDatasets();
  return (
    <FieldsEditor
      scope={{ kind: "applicationForm", formRef }}
      fields={form.fields}
      datasets={datasets.data ?? []}
      canManage={form.canEdit ?? false}
      noun="question"
    />
  );
}

function ResponsesTab({
  formId,
  formRef
}: {
  formId: string;
  formRef: string;
}) {
  // The list hook has always accepted a status; the screen just never offered it,
  // so a form with fifty decided responses buried the three that needed a look.
  const [status, setStatus] = useSearchParamState("responses", "all");
  const query = useApplicationResponses({
    formId,
    status: status === "all" ? undefined : (status as ApplicationResponseStatus)
  });

  const filter = (
    <SegmentedControl
      value={status}
      onValueChange={(value) => value && setStatus(value)}
      aria-label="Filter by status"
    >
      <SegmentedControlItem value="all">All</SegmentedControlItem>
      {applicationResponseStatuses.map((value) => (
        <SegmentedControlItem key={value} value={value}>
          {responseStatusLabel[value]}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );

  return (
    <Stack gap="md">
      <div className="overflow-x-auto scrollbar-thin">{filter}</div>

      {query.isPending ? (
        <LoadingState label="Loading responses…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState
          icon={<Inbox aria-hidden />}
          title={status === "all" ? "No responses yet" : "No responses with this status"}
          description={
            status === "all"
              ? "Submitted applications show up here for review."
              : "Try a different status."
          }
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Applicant</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Submitted</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.map((response) => (
                <TableRow key={response.id}>
                  <TableCell>
                    <Link
                      to={`/applications/${formRef}/responses/${response.id}`}
                      className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ApplicantIdentity applicant={response.applicant} />
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Badge variant={responseStatusBadge[response.status]}>
                      {responseStatusLabel[response.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {formatDate(response.submittedAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}

function SettingsTab({
  formRef,
  form
}: {
  formRef: string;
  form: ApplicationFormDetail;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const navigate = useNavigate();
  const update = useUpdateApplicationForm(formRef);
  const remove = useDeleteApplicationForm(formRef);
  const isDepartmentForm = form.kind === "department";
  const departments = useDepartments({ enabled: isDepartmentForm });

  const { draft, edit, dirty } = useDraft({
    title: form.title,
    description: form.description ?? "",
    status: form.status,
    targetDepartmentId: form.targetDepartmentId ?? ""
  });
  useUnsavedChanges(dirty);

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const { targetDepartmentId, ...next } = {
      ...draft,
      title: draft.title.trim(),
      description: draft.description.trim()
    };
    edit(next);
    update.mutate(
      {
        ...next,
        description: next.description || null,
        // Only department forms have a target, and it must stay set for them.
        ...(isDepartmentForm && targetDepartmentId ? { targetDepartmentId } : {})
      },
      { onSuccess: () => toast({ title: "Form updated", variant: "success" }) }
    );
  }

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleDelete() {
    await remove.mutateAsync(undefined);
    toast({ title: `Deleted ${form.title}`, variant: "success" });
    navigate("/applications", alreadySaved);
  }

  return (
    <Stack gap="lg">
      <Card>
        <form onSubmit={handleSave} className="p-5">
          <Stack gap="md">
            {update.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save form</AlertTitle>
                <AlertDescription>{errorMessage(update.error)}</AlertDescription>
              </Alert>
            ) : null}

            <Field required>
              <FieldLabel>Title</FieldLabel>
              <FieldControl>
                <Input
                  value={draft.title}
                  onChange={(event) => edit({ title: event.target.value })}
                  maxLength={120}
                  required
                />
              </FieldControl>
            </Field>

            <Field>
              <FieldLabel>Description</FieldLabel>
              <FieldControl>
                <Textarea
                  value={draft.description}
                  onChange={(event) => edit({ description: event.target.value })}
                  rows={2}
                  maxLength={2000}
                />
              </FieldControl>
            </Field>

            {isDepartmentForm ? (
              <Field required>
                <FieldLabel>Department</FieldLabel>
                <Combobox
                  options={(departments.data ?? []).map((department) => ({
                    value: department.id,
                    label: department.name,
                    iconUrl: department.iconUrl
                  }))}
                  value={draft.targetDepartmentId}
                  onChange={(targetDepartmentId) => edit({ targetDepartmentId })}
                  placeholder={departments.isPending ? "Loading departments…" : "Choose a department"}
                  searchPlaceholder="Search departments"
                  emptyText="No departments"
                  disabled={departments.isPending}
                  aria-label="Department this form recruits for"
                />
                <FieldDescription>
                  Who an accepted applicant joins. Changing it re-points new acceptances; decisions
                  already made keep the department they were made against.
                </FieldDescription>
              </Field>
            ) : null}

            <Field>
              <FieldLabel>Status</FieldLabel>
              <Select
                value={draft.status}
                onValueChange={(value) => edit({ status: value as ApplicationFormStatus })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">Draft — not accepting submissions</SelectItem>
                  <SelectItem value="open">Open — accepting submissions</SelectItem>
                  <SelectItem value="closed">Closed — no new submissions</SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription>Only open forms appear on the apply page.</FieldDescription>
            </Field>

            <div className="flex justify-end">
              <Button type="submit" loading={update.isPending} disabled={!dirty}>
                Save changes
              </Button>
            </div>
          </Stack>
        </form>
      </Card>

      <Card className="border-destructive/40">
        <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">Delete this form</p>
            <p className="text-sm text-muted-foreground">
              Submitted responses are removed with the form. This can't be undone.
            </p>
          </div>
          <Button
            variant="destructive"
            className="sm:shrink-0"
            onClick={() =>
              confirm({
                title: `Delete ${form.title}?`,
                description:
                  "This removes the form, its questions, and every response submitted to it — including the ones already decided.",
                confirmLabel: "Delete form",
                destructive: true,
                onConfirm: handleDelete
              })
            }
          >
            <Trash2 aria-hidden />
            Delete form
          </Button>
        </div>
      </Card>

      {dialog}
    </Stack>
  );
}
