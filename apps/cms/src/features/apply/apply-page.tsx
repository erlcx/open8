import { Link, useNavigate } from "react-router-dom";
import {
  Badge,
  Button,
  Card,
  DepartmentPlate,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Stack,
  useToast
} from "@open8/ui";

import { useApplyForms, useMyApplications, useWithdrawApplication } from "../../lib/applications";
import { useJoinCommunity } from "../../lib/communities";
import { errorMessage } from "@open8/api-client";
import { formatDate } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { isResponseInFlight, responseStatusBadge, responseStatusLabel } from "../applications/application-meta";

export function ApplyPage() {
  const forms = useApplyForms();
  const mine = useMyApplications();

  if (forms.isPending) {
    return <LoadingState label="Loading…" />;
  }
  if (forms.isError) {
    return <ErrorState description={errorMessage(forms.error)} onRetry={() => forms.refetch()} />;
  }

  const { community } = forms.data;
  const isPublic = community.accessMode === "public";

  return (
    <Stack gap="lg">
      <PageHeader title={`${isPublic ? "Join" : "Apply to"} ${community.name}`} />

      {isPublic ? (
        <JoinCommunityCard communityName={community.name} />
      ) : forms.data.forms.length === 0 ? (
        <EmptyState title="There's nothing you can apply for right now" />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {forms.data.forms.map((form) => (
              <li key={form.id} className="flex items-center justify-between gap-4 px-5 py-4">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
                    {form.title}
                    {form.targetDepartment ? <DepartmentPlate department={form.targetDepartment} /> : null}
                  </p>
                  {form.description ? (
                    <p className="mt-0.5 text-sm text-muted-foreground">{form.description}</p>
                  ) : null}
                </div>
                <Button asChild variant="secondary" className="shrink-0">
                  <Link to={`/apply/${form.slug}`} aria-label={`Apply: ${form.title}`}>
                    Apply
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <MyApplicationsSection mine={mine} />
    </Stack>
  );
}

function JoinCommunityCard({ communityName }: { communityName: string }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const join = useJoinCommunity();

  function handleJoin() {
    join.mutate(undefined, {
      onSuccess: () => {
        toast({ title: `Joined ${communityName}`, variant: "success" });
        navigate("/");
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <Card className="flex items-center justify-between gap-4 px-5 py-4">
      <p className="text-sm">Anyone can join. You'll be a member right away.</p>
      <Button className="shrink-0" loading={join.isPending} onClick={handleJoin}>
        Join
      </Button>
    </Card>
  );
}

function MyApplicationsSection({
  mine
}: {
  mine: ReturnType<typeof useMyApplications>;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const withdraw = useWithdrawApplication();

  // Loading and failure are not the same answer as "you never applied".
  if (mine.isPending) {
    return <LoadingState label="Loading your applications…" />;
  }
  if (mine.isError) {
    return (
      <ErrorState
        title="Couldn't load your applications"
        description={errorMessage(mine.error)}
        onRetry={() => mine.refetch()}
      />
    );
  }
  if (mine.data.length === 0) {
    return null;
  }

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleWithdraw(responseId: string) {
    await withdraw.mutateAsync(responseId);
    toast({ title: "Application withdrawn", variant: "success" });
  }

  return (
    <Stack gap="sm">
      <h2 className="text-[17px] font-semibold leading-6">Your applications</h2>
      <Card>
        <ul className="divide-y divide-border">
          {mine.data.map((application) => (
            <li
              key={application.id}
              className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold">{application.form.title}</p>
                <p className="text-[13px] text-muted-foreground">
                  Submitted {formatDate(application.submittedAt)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <Badge variant={responseStatusBadge[application.status]}>
                  {responseStatusLabel[application.status]}
                </Badge>
                {isResponseInFlight(application.status) ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={withdraw.isPending && withdraw.variables === application.id}
                    onClick={() =>
                      confirm({
                        title: `Withdraw your ${application.form.title} application?`,
                        description:
                          "It won't be reviewed any more. You can apply again while the form is open.",
                        confirmLabel: "Withdraw",
                        destructive: true,
                        onConfirm: () => handleWithdraw(application.id)
                      })
                    }
                  >
                    Withdraw
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </Card>
      {dialog}
    </Stack>
  );
}
