import { Link } from "react-router-dom";
import { FileText, Inbox } from "lucide-react";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Forbidden,
  LoadingState,
  PageHeader,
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
  TabsTrigger
} from "@openten8/ui";

import type { ApplicationForm, ApplicationResponseListItem } from "../../lib/api";
import { useApplicationForms, useApplicationResponses } from "../../lib/applications";
import { errorMessage, isForbidden } from "@openten8/api-client";
import { formatDate } from "../../lib/format";
import { useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";
import { ApplicantIdentity } from "./applicant-identity";
import { ApplicationFormDialog } from "./application-form-dialog";
import {
  formKindLabel,
  formStatusBadge,
  formStatusLabel,
  responseStatusBadge,
  responseStatusLabel
} from "./application-meta";

export function ApplicationsPage() {
  const { community, viewer } = useCommunityContext();
  const [tab, setTab] = useSearchParamState("tab", "pending");
  const query = useApplicationForms({ enabled: viewer.canReadApplications });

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
      <PageHeader
        eyebrow={community.name}
        title="Applications"
        description="Build the forms people use to join your community or its departments, and review who applies."
        actions={
          viewer.canManageApplications || viewer.applicationEditDepartmentIds.length > 0 ? (
            <ApplicationFormDialog />
          ) : null
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="pending">Pending</TabsTrigger>
          <TabsTrigger value="forms">Forms</TabsTrigger>
        </TabsList>

        <TabsContent value="pending">
          <PendingTab />
        </TabsContent>

        <TabsContent value="forms">
          {query.isPending ? (
            <LoadingState label="Loading forms…" />
          ) : query.isError ? (
            isForbidden(query.error) ? (
              <Forbidden requiredPermission="cms.applications.read" />
            ) : (
              <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
            )
          ) : query.data.length === 0 ? (
            <EmptyState
              icon={<FileText aria-hidden />}
              title="No application forms yet"
              description={
                viewer.canManageApplications
                  ? "Create a community or department form, add its questions, then open it for submissions."
                  : "Application forms will appear here once they're created."
              }
            />
          ) : (
            <Card className="overflow-hidden p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Form</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {query.data.map((form) => (
                    <FormRow key={form.id} form={form} />
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </Stack>
  );
}

/**
 * Everything waiting on a decision, across every form.
 *
 * The response list endpoint already takes a status and returns each row's own
 * form, so "what do I have to review today" was one request away — it just had
 * no screen. Without it, finding new submissions meant opening each form in turn
 * and reading its responses tab.
 */
function PendingTab() {
  const query = useApplicationResponses({ status: "submitted" });

  if (query.isPending) {
    return <LoadingState label="Loading applications…" />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }
  if (query.data.length === 0) {
    return (
      <EmptyState
        icon={<Inbox aria-hidden />}
        title="Nothing waiting"
        description="New submissions across all of your forms show up here."
      />
    );
  }

  return (
    <Card className="overflow-hidden p-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Applicant</TableHead>
            <TableHead>Form</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Submitted</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {query.data.map((response) => (
            <PendingRow key={response.id} response={response} />
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function PendingRow({
  response
}: {
  response: ApplicationResponseListItem;
}) {
  const href = `/applications/${response.form.id}/responses/${response.id}`;
  return (
    <TableRow>
      <TableCell>
        <Link to={href} className="rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ApplicantIdentity applicant={response.applicant} />
        </Link>
      </TableCell>
      <TableCell>
        <span className="flex items-center gap-2">
          <span className="text-sm text-foreground">{response.form.title}</span>
          <Badge variant="neutral">{formKindLabel[response.form.kind]}</Badge>
        </span>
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
  );
}

function FormRow({ form }: { form: ApplicationForm; }) {
  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/applications/${form.slug}`}
          className="min-w-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="font-medium text-foreground hover:underline">{form.title}</span>
          {form.description ? (
            <span className="block truncate text-xs text-muted-foreground">{form.description}</span>
          ) : null}
        </Link>
      </TableCell>
      <TableCell>
        <Badge variant="neutral">{formKindLabel[form.kind]}</Badge>
      </TableCell>
      <TableCell>
        <Badge variant={formStatusBadge[form.status]}>{formStatusLabel[form.status]}</Badge>
      </TableCell>
    </TableRow>
  );
}
