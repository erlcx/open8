import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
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
      <div>
        <Link
          to="/apply"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden className="size-4" />
          Back
        </Link>
        {query.data ? <PageHeader eyebrow="Apply" title={query.data.title} description={query.data.description ?? undefined} /> : null}
      </div>

      {query.isPending ? (
        <LoadingState label="Loading form…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <Card className="p-5">
          <form onSubmit={handleSubmit}>
            <Stack gap="lg">
              {submit.isError ? (
                <Alert variant="destructive">
                  <AlertTitle>Couldn't submit application</AlertTitle>
                  <AlertDescription>{errorMessage(submit.error)}</AlertDescription>
                </Alert>
              ) : null}

              {query.data.fields.length === 0 ? (
                <p className="text-sm text-muted-foreground">This form has no questions — just submit to apply.</p>
              ) : (
                <FieldValueForm fields={query.data.fields} values={values} onChange={setValues} />
              )}

              <div className="flex justify-end">
                <Button type="submit" loading={submit.isPending}>
                  Submit application
                </Button>
              </div>
            </Stack>
          </form>
        </Card>
      )}
    </Stack>
  );
}
