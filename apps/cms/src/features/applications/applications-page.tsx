import { Link } from "react-router-dom";
import {
  Badge,
  Card,
  DepartmentPlate,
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
} from "@open8/ui";

import type { ApplicationFormListItem, ApplicationResponseListItem } from "../../lib/api";
import { useApplicationForms, useApplicationResponses } from "../../lib/applications";
import { errorMessage, isForbidden } from "@open8/api-client";
import { formatDate } from "../../lib/format";
import { useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";
import { ApplicantIdentity } from "./applicant-identity";
import { ApplicationFormDialog } from "./application-form-dialog";
import {
  formStatusBadge,
  formStatusLabel,
  responseStatusBadge,
  responseStatusLabel,
  undecidedResponses
} from "./application-meta";

export function ApplicationsPage() {
  const { viewer } = useCommunityContext();
  const [tab, setTab] = useSearchParamState("tab", "pending");
  const query = useApplicationForms({ enabled: viewer.canReadApplications });
  const responses = useApplicationResponses({}, { enabled: viewer.canReadApplications });
  const undecided = responses.data && undecidedResponses(responses.data);

  if (!viewer.canReadApplications || (query.isError && isForbidden(query.error))) {
    return (
      <Forbidden
        requiredPermission="cms.applications.read"
        description="You don't have permission to see applications."
      />
    );
  }

  const canCreate = viewer.canManageApplications || viewer.applicationEditDepartmentIds.length > 0;

  return (
    <Stack gap="lg">
      <PageHeader
        title="Applications"
        actions={tab === "forms" && canCreate ? <ApplicationFormDialog /> : null}
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="pending">
            Needs a decision
            {undecided ? <span className="font-normal text-muted-foreground">{undecided.length}</span> : null}
          </TabsTrigger>
          <TabsTrigger value="forms">Forms</TabsTrigger>
        </TabsList>

        <TabsContent value="pending">
          {responses.isPending ? (
            <LoadingState label="Loading applications…" />
          ) : responses.isError ? (
            <ErrorState description={errorMessage(responses.error)} onRetry={() => responses.refetch()} />
          ) : (
            <PendingTable responses={undecided ?? []} />
          )}
        </TabsContent>

        <TabsContent value="forms">
          {query.isPending ? (
            <LoadingState label="Loading forms…" />
          ) : query.isError ? (
            <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
          ) : query.data.length === 0 ? (
            <EmptyState
              title="No application forms yet"
              description="People can't apply until there's an open form."
            />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Form</TableHead>
                    <TableHead>For joining</TableHead>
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
 * Includes applications under review or at interview: they're still somebody's to
 * finish, and a queue of only new submissions loses them.
 */
function PendingTable({ responses }: { responses: ApplicationResponseListItem[] }) {
  if (responses.length === 0) {
    return <EmptyState title="Nobody is waiting for a decision" />;
  }

  return (
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Applicant</TableHead>
            <TableHead>Applied to</TableHead>
            <TableHead>Submitted</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {responses.map((response) => (
            <TableRow key={response.id}>
              <TableCell>
                <Link
                  to={`/applications/${response.form.id}/responses/${response.id}`}
                  className="group block rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ApplicantIdentity applicant={response.applicant} />
                </Link>
              </TableCell>
              <TableCell>
                <span className="flex items-center gap-3 whitespace-nowrap">
                  {response.form.title}
                  {response.form.targetDepartment ? (
                    <DepartmentPlate department={response.form.targetDepartment} />
                  ) : null}
                </span>
              </TableCell>
              <TableCell className="whitespace-nowrap text-muted-foreground">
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
  );
}

function FormRow({ form }: { form: ApplicationFormListItem }) {
  return (
    <TableRow>
      <TableCell className="w-full">
        <Link
          to={`/applications/${form.slug}`}
          className="group block min-w-40 rounded-sm leading-[18px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="font-semibold group-hover:underline">{form.title}</span>
          {form.description ? (
            <span className="line-clamp-1 text-[13px] text-muted-foreground">{form.description}</span>
          ) : null}
        </Link>
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {form.targetDepartment ? <DepartmentPlate department={form.targetDepartment} /> : "The community"}
      </TableCell>
      <TableCell>
        <Badge variant={formStatusBadge[form.status]}>{formStatusLabel[form.status]}</Badge>
      </TableCell>
    </TableRow>
  );
}
