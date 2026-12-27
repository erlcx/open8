import { Link, useNavigate } from "react-router-dom";
import { FileText } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Rule,
  Stack,
  useToast
} from "@openten8/ui";

import { useApplyForms, useMyApplications, useWithdrawApplication } from "../../lib/applications";
import { useJoinCommunity } from "../../lib/communities";
import { errorMessage } from "@openten8/api-client";
import { formatDate } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { formKindLabel, isResponseInFlight, responseStatusBadge, responseStatusLabel } from "../applications/application-meta";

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
      <PageHeader
        eyebrow={isPublic ? "Join" : "Apply"}
        title={community.name}
        description={
          isPublic
            ? "This is a public community — join instantly to get access."
            : "Pick a form to apply. We'll let you track each application's status here."
        }
      />

      {isPublic ? (
        <JoinCommunityCard communityName={community.name} />
      ) : forms.data.forms.length === 0 ? (
        <EmptyState
          icon={<FileText aria-hidden />}
          title="Nothing open to apply for"
          description="There are no open forms you're eligible for right now. Check back later."
        />
      ) : (
        <Stack gap="sm">
          {forms.data.forms.map((form) => (
            <Card key={form.id} className="p-4">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground">{form.title}</span>
                    <Badge variant="neutral">{formKindLabel[form.kind]}</Badge>
                  </div>
                  {form.targetDepartment ? (
                    <span className="block text-xs text-muted-foreground">{form.targetDepartment}</span>
                  ) : null}
                  {form.description ? (
                    <span className="mt-1 block text-sm text-muted-foreground">{form.description}</span>
                  ) : null}
                </div>
                <Button asChild className="shrink-0">
                  <Link to={`/apply/${form.slug}`}>Apply</Link>
                </Button>
              </div>
            </Card>
          ))}
        </Stack>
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
    <Card className="p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <span className="font-medium text-foreground">Join this community</span>
          <span className="mt-1 block text-sm text-muted-foreground">
            You'll become an active member right away.
          </span>
        </div>
        <Button className="shrink-0" loading={join.isPending} onClick={handleJoin}>
          Join
        </Button>
      </div>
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

  /*
    A failed fetch used to be folded in with "nothing here" and hid the section
    outright, so an applicant whose list failed to load was told, silently, that
    they had never applied. Loading and failure are separate answers.
  */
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
      <Rule label="Your applications" />
      {mine.data.map((application) => (
        <Card key={application.id} className="p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <span className="font-medium text-foreground">{application.form.title}</span>
              <span className="block text-xs text-muted-foreground">
                Submitted {formatDate(application.submittedAt)}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Badge variant={responseStatusBadge[application.status]}>
                {responseStatusLabel[application.status]}
              </Badge>
              {isResponseInFlight(application.status) ? (
                <Button
                  variant="outline"
                  size="sm"
                  loading={withdraw.isPending && withdraw.variables === application.id}
                  onClick={() =>
                    confirm({
                      title: `Withdraw your ${application.form.title} application?`,
                      description:
                        "It stops being reviewed and can't be reopened — you'd have to apply again while the form is open.",
                      confirmLabel: "Withdraw application",
                      destructive: true,
                      onConfirm: () => handleWithdraw(application.id)
                    })
                  }
                >
                  Withdraw
                </Button>
              ) : null}
            </div>
          </div>
        </Card>
      ))}
      {dialog}
    </Stack>
  );
}
