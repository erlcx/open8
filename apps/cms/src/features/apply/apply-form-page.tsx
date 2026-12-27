import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  ErrorState,
  LoadingState,
  PageHeader,
  Stack,
  useToast
} from "@open8/ui";

import { BackLink } from "../../components/back-link";
import { useApplyForm, useSubmitApplication } from "../../lib/applications";
import { errorMessage } from "@open8/api-client";
import { usePageTitle } from "../../lib/use-page-title";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { FieldValueForm, type FieldValues } from "../records/field-value-form";

export function ApplyFormPage() {
  const { formRef = "" } = useParams<{ formRef: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const query = useApplyForm(formRef);
  const submit = useSubmitApplication(formRef);
  const [values, setValues] = useState<FieldValues>({});
  usePageTitle(query.data?.title);
  useUnsavedChanges(Object.keys(values).length > 0);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    submit.mutate(values, {
      onSuccess: () => {
        toast({ title: "Application submitted", variant: "success" });
        navigate("/apply", alreadySaved);
      }
    });
  }

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={<BackLink to="/apply">All forms</BackLink>}
        title={query.data?.title ?? "Application"}
        description={query.data?.description}
      />

      {query.isPending ? (
        <LoadingState label="Loading form…" />
      ) : query.isError ? (
        <ErrorState title="You can't use this form right now" description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <Card className="p-5">
          <form onSubmit={handleSubmit}>
            <Stack gap="lg">
              {submit.isError ? (
                <Alert variant="destructive">
                  <AlertTitle>Couldn't submit your application</AlertTitle>
                  <AlertDescription>{errorMessage(submit.error)}</AlertDescription>
                </Alert>
              ) : null}

              {query.data.fields.length === 0 ? (
                <p className="text-sm text-muted-foreground">This form has no questions. Submit it to apply.</p>
              ) : (
                <FieldValueForm fields={query.data.fields} values={values} onChange={setValues} />
              )}

              <Button type="submit" loading={submit.isPending} className="self-start">
                Submit application
              </Button>
            </Stack>
          </form>
        </Card>
      )}
    </Stack>
  );
}
