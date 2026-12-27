import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError, errorMessage } from "@open8/api-client";
import { useSession } from "@open8/app-shell";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  PersonAvatar,
  Stack
} from "@open8/ui";

import { BackLink } from "../../components/back-link";
import { useApplyForm, useApplyForms, useMyApplications, useSubmitApplication } from "../../lib/applications";
import { usePageTitle } from "../../lib/use-page-title";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { FieldValueForm, type FieldValues } from "../records/field-value-form";

export function ApplyFormPage() {
  const { formRef = "" } = useParams<{ formRef: string }>();
  const navigate = useNavigate();
  const query = useApplyForm(formRef);
  const forms = useApplyForms().data?.forms;
  const applications = useMyApplications().data;
  const submit = useSubmitApplication(formRef);
  const [values, setValues] = useState<FieldValues>({});
  usePageTitle(query.data?.title);
  useUnsavedChanges(Object.keys(values).length > 0);

  // With this form alone, the page before it would only lead back here.
  const listed = (forms?.length ?? 0) > 1 || (applications?.length ?? 0) > 0;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    submit.mutate(values, {
      onSuccess: () => navigate("/apply", { state: { ...alreadySaved.state, sent: true } })
    });
  }

  return (
    <Stack gap="lg" className="mx-auto max-w-2xl">
      <PageHeader
        breadcrumb={<BackLink to={listed ? "/apply" : "/"}>{listed ? "Applications" : "Home"}</BackLink>}
        title={query.data?.title ?? "Apply"}
        description={query.data?.description}
      />

      {query.isPending ? (
        <LoadingState label="Loading form…" />
      ) : query.isError ? (
        query.error instanceof ApiError && query.error.status < 500 ? (
          <EmptyState
            title={unavailable(query.error)}
            action={
              <Button asChild variant="secondary">
                <Link to="/apply">See your applications</Link>
              </Button>
            }
          />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : (
        <Card className="p-5">
          <form onSubmit={handleSubmit}>
            <Stack gap="lg">
              <Applicant />
              {query.data.fields.length > 0 ? (
                <FieldValueForm fields={query.data.fields} values={values} onChange={setValues} />
              ) : (
                <p className="text-sm text-muted-foreground">This form has no questions.</p>
              )}
              {submit.isError ? (
                <Alert variant="destructive">
                  <AlertTitle>Couldn't send your application</AlertTitle>
                  <AlertDescription>{errorMessage(submit.error)}</AlertDescription>
                </Alert>
              ) : null}
              <Button type="submit" loading={submit.isPending} className="self-start">
                Send application
              </Button>
            </Stack>
          </form>
        </Card>
      )}
    </Stack>
  );
}

function unavailable({ code }: ApiError) {
  if (code === "conflict") return "You already applied, and staff haven't decided yet";
  if (code === "forbidden") return "You can't apply with this form";
  return "This form isn't open any more";
}

/** Staff see who's applying, so the form doesn't have to ask. */
function Applicant() {
  const { data: session } = useSession();
  if (!session) return null;
  const { displayName, robloxUsername } = session.account;
  return (
    <div className="flex items-center gap-3">
      <PersonAvatar size="lg" name={displayName} src={session.user.image} />
      <div className="min-w-0 text-sm">
        <p className="truncate font-semibold">{displayName}</p>
        <p className="text-muted-foreground">
          Staff see your Roblox name{robloxUsername ? `, @${robloxUsername}` : ""}.
        </p>
      </div>
    </div>
  );
}
