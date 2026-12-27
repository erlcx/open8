import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Card,
  Combobox,
  DepartmentCrest,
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
  SaveBar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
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
import {
  applicationFormStatuses,
  applicationResponseStatuses,
  type ApplicationFormStatus,
  type ApplicationResponseStatus
} from "@open8/types";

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
import { BackLink } from "../../components/back-link";
import { DeleteSection } from "../../components/delete-section";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { useSearchParamState } from "../../lib/use-search-param";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { FieldsEditor } from "../records/fields-editor";
import { ApplicantIdentity } from "./applicant-identity";
import {
  formStatusBadge,
  formStatusLabel,
  responseStatusBadge,
  responseStatusLabel
} from "./application-meta";

export function ApplicationFormPage() {
  const { viewer } = useCommunityContext();
  const { formRef = "" } = useParams<{ formRef: string }>();
  const query = useApplicationForm(formRef);
  usePageTitle(query.data?.title);
  const [tab, setTab] = useSearchParamState("tab", "responses");

  if (!viewer.canReadApplications || (query.isError && isForbidden(query.error))) {
    return (
      <Forbidden
        requiredPermission="cms.applications.read"
        description="You don't have permission to see this form."
      />
    );
  }
  if (query.isPending) {
    return <LoadingState label="Loading form…" />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  const form = query.data;
  const canEdit = form.canEdit ?? false;

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={<BackLink to="/applications?tab=forms">Application forms</BackLink>}
        title={form.title}
        description={form.description ?? undefined}
        actions={<Badge variant={formStatusBadge[form.status]}>{formStatusLabel[form.status]}</Badge>}
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="responses">Responses</TabsTrigger>
          <TabsTrigger value="questions">Questions</TabsTrigger>
          {canEdit ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="responses">
          <ResponsesTab formId={form.id} formRef={formRef} />
        </TabsContent>

        <TabsContent value="questions">
          <Stack gap="md">
            {canEdit && form.status !== "draft" ? (
              <Alert>
                <AlertTitle>This form is {formStatusLabel[form.status].toLowerCase()}</AlertTitle>
                <AlertDescription>
                  Editing questions changes the form people are filling in. Close it first if you want to revise it.
                </AlertDescription>
              </Alert>
            ) : null}
            <ApplicationQuestions formRef={formRef} form={form} />
          </Stack>
        </TabsContent>

        {/* `forceMount`: the settings form holds an unsaved draft in local state,
            and Radix unmounts inactive tab content. */}
        {canEdit ? (
          <TabsContent value="settings" forceMount className="data-[state=inactive]:hidden">
            <SettingsTab formRef={formRef} form={form} />
          </TabsContent>
        ) : null}
      </Tabs>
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

function ResponsesTab({ formId, formRef }: { formId: string; formRef: string }) {
  const [status, setStatus] = useSearchParamState("responses", "all");
  const query = useApplicationResponses({
    formId,
    status: status === "all" ? undefined : (status as ApplicationResponseStatus)
  });

  return (
    <Stack gap="md">
      <Select value={status} onValueChange={setStatus}>
        <SelectTrigger className="w-44" aria-label="Status">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All statuses</SelectItem>
          {applicationResponseStatuses.map((value) => (
            <SelectItem key={value} value={value}>
              {responseStatusLabel[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {query.isPending ? (
        <LoadingState label="Loading responses…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState title={status === "all" ? "Nobody has applied yet" : "No responses with this status"} />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Applicant</TableHead>
                <TableHead className="hidden sm:table-cell">Submitted</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.map((response) => (
                <TableRow key={response.id}>
                  <TableCell>
                    <Link
                      to={`/applications/${formRef}/responses/${response.id}`}
                      className="group block rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ApplicantIdentity applicant={response.applicant} />
                    </Link>
                  </TableCell>
                  <TableCell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                    {formatDate(response.submittedAt)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={responseStatusBadge[response.status]} className="whitespace-nowrap">
                      {responseStatusLabel[response.status]}
                    </Badge>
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
  const navigate = useNavigate();
  const update = useUpdateApplicationForm(formRef);
  const remove = useDeleteApplicationForm(formRef);
  const isDepartmentForm = form.kind === "department";
  const departments = useDepartments({ enabled: isDepartmentForm });

  const { draft, edit, discard, dirty } = useDraft({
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
    navigate("/applications?tab=forms", alreadySaved);
  }

  return (
    <Stack gap="lg" className="max-w-2xl">
      <form onSubmit={handleSave}>
        <Stack gap="md">
          {update.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't save the form</AlertTitle>
              <AlertDescription>{errorMessage(update.error)}</AlertDescription>
            </Alert>
          ) : null}
          <Card className="p-5">
            <Stack gap="md">
              <Field>
                <FieldLabel>Status</FieldLabel>
                <Select
                  value={draft.status}
                  onValueChange={(value) => edit({ status: value as ApplicationFormStatus })}
                >
                  <SelectTrigger className="max-w-60">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {applicationFormStatuses.map((status) => (
                      <SelectItem key={status} value={status}>
                        {formStatusLabel[status]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>{statusMeaning[draft.status]}</FieldDescription>
              </Field>

              <Field required>
                <FieldLabel>Title</FieldLabel>
                <FieldControl>
                  <Input
                    value={draft.title}
                    onChange={(event) => edit({ title: event.target.value })}
                    placeholder="LSP recruitment"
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
                    placeholder="Recruiting for night patrol. Interviews on weekends."
                    rows={3}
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
                      icon: <DepartmentCrest department={department} size="sm" />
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
                    People you accept from now on join this one. Earlier decisions stay as they are.
                  </FieldDescription>
                </Field>
              ) : null}
            </Stack>
          </Card>
          <SaveBar dirty={dirty} saving={update.isPending} onDiscard={discard} />
        </Stack>
      </form>

      <DeleteSection
        name={form.title}
        noun="form"
        consequence="Its questions and every application to it are deleted too, including the ones already decided. This can't be undone."
        onDelete={handleDelete}
      />
    </Stack>
  );
}

/** What each status means for the people applying. */
const statusMeaning: Record<ApplicationFormStatus, string> = {
  draft: "Only staff can see it.",
  open: "It's on the apply page and people can send it in.",
  closed: "Nobody can apply with it. Applications already sent in still need a decision."
};
