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

import type { ApplicationResponseStatus } from "@open8/types";

import type { ApplicationFormListItem, ApplicationResponseListItem } from "../../lib/api";
import { useApplicationForms, useApplicationResponses } from "../../lib/applications";
import { errorMessage, isForbidden } from "@open8/api-client";
import { formatDateTime } from "../../lib/format";
import { useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";
import { ApplicantIdentity } from "./applicant-identity";
import { ApplicationFormDialog } from "./application-form-dialog";
import {
  formStatusBadge,
  formStatusLabel,
  responseStatusBadge,
  responseStatusLabel,
  undecidedResponses,
  waitingFor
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
                    <TableHead className="hidden sm:table-cell">For joining</TableHead>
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

/** Everything waiting on a decision, across every form, longest waiting first. */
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
            <TableHead className="hidden sm:table-cell">Applied to</TableHead>
            <TableHead className="w-px whitespace-nowrap">Waiting</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {responses.map((response) => (
            <TableRow key={response.id}>
              <TableCell>
                <Link
                  to={`/applications/${response.form.id}/responses/${response.id}`}
                  className="group flex items-center gap-x-6 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ApplicantIdentity applicant={response.applicant} />
                  <span className="hidden sm:block">
                    <Stage status={response.status} />
                  </span>
                </Link>
                {/* On a phone the rest is under the name. */}
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 pl-11 sm:hidden">
                  <AppliedTo form={response.form} />
                  <Stage status={response.status} />
                </div>
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <AppliedTo form={response.form} />
                </span>
              </TableCell>
              <TableCell className="whitespace-nowrap align-top tabular-nums text-muted-foreground sm:align-middle">
                <time dateTime={response.submittedAt} title={formatDateTime(response.submittedAt)}>
                  {waitingFor(response.submittedAt)}
                </time>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function AppliedTo({ form }: { form: ApplicationResponseListItem["form"] }) {
  return (
    <>
      {form.title}
      {form.targetDepartment ? <DepartmentPlate department={form.targetDepartment} /> : null}
    </>
  );
}

/** How far along it is. Not having been looked at yet is what the list is for. */
function Stage({ status }: { status: ApplicationResponseStatus }) {
  if (status === "submitted") return null;
  return <Badge variant={responseStatusBadge[status]}>{responseStatusLabel[status]}</Badge>;
}

function FormRow({ form }: { form: ApplicationFormListItem }) {
  return (
    <TableRow>
      <TableCell className="w-full">
        <Link
          to={`/applications/${form.slug}`}
          className="group block rounded-sm leading-[18px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="font-semibold group-hover:underline">{form.title}</span>
          {form.description ? (
            <span className="line-clamp-1 text-[13px] text-muted-foreground">{form.description}</span>
          ) : null}
        </Link>
      </TableCell>
      <TableCell className="hidden whitespace-nowrap sm:table-cell">
        {form.targetDepartment ? <DepartmentPlate department={form.targetDepartment} /> : "The community"}
      </TableCell>
      <TableCell>
        <Badge variant={formStatusBadge[form.status]}>{formStatusLabel[form.status]}</Badge>
      </TableCell>
    </TableRow>
  );
}
