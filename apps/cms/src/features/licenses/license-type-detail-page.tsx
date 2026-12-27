import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Card,
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
  SaveBar,
  Stack,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast
} from "@open8/ui";

import type { LicenseTypeDetail } from "../../lib/api";
import { useDatasets } from "../../lib/datasets";
import { useDeleteLicenseType, useLicenseType, useUpdateLicenseType } from "../../lib/licenses";
import { errorMessage, isForbidden } from "@open8/api-client";
import { BackLink } from "../../components/back-link";
import { DeleteSection } from "../../components/delete-section";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { FieldsEditor } from "../records/fields-editor";

export function LicenseTypeDetailPage() {
  const { viewer } = useCommunityContext();
  const { typeRef = "" } = useParams<{ typeRef: string }>();
  const query = useLicenseType(typeRef);
  usePageTitle(query.data?.name);
  const datasets = useDatasets();

  if (!viewer.canReadSchemas) {
    return (
      <Forbidden
        description="You don't have permission to view this community's license types."
      />
    );
  }

  return (
    <Stack gap="lg">
      {query.data ? (
        <PageHeader
          breadcrumb={<BackLink to="/records/license-types">License types</BackLink>}
          title={query.data.name}
          description={query.data.description}
        />
      ) : null}

      {query.isPending ? (
        <LoadingState label="Loading license type…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : (
        <Tabs defaultValue="fields">
          <TabsList>
            <TabsTrigger value="fields">Fields</TabsTrigger>
            {viewer.canManageSchemas ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
          </TabsList>

          <TabsContent value="fields">
            <FieldsEditor
              scope={{ kind: "licenseType", typeRef }}
              fields={query.data.fields}
              datasets={datasets.data ?? []}
              canManage={viewer.canManageSchemas}
            />
          </TabsContent>

          {viewer.canManageSchemas ? (
            <TabsContent value="settings" forceMount className="data-[state=inactive]:hidden">
              <LicenseTypeSettingsTab typeRef={typeRef} licenseType={query.data} />
            </TabsContent>
          ) : null}
        </Tabs>
      )}
    </Stack>
  );
}

function LicenseTypeSettingsTab({
  typeRef,
  licenseType
}: {
  typeRef: string;
  licenseType: LicenseTypeDetail;
}) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const update = useUpdateLicenseType(typeRef);
  const remove = useDeleteLicenseType(typeRef);

  const { draft, edit, discard, dirty } = useDraft({
    name: licenseType.name,
    description: licenseType.description ?? ""
  });
  useUnsavedChanges(dirty);

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const next = { name: draft.name.trim(), description: draft.description.trim() };
    edit(next);
    update.mutate(
      { ...next, description: next.description || null },
      { onSuccess: () => toast({ title: "License type updated", variant: "success" }) }
    );
  }

  async function handleDelete() {
    await remove.mutateAsync(undefined);
    toast({ title: `Deleted ${licenseType.name}`, variant: "success" });
    navigate("/records/license-types", alreadySaved);
  }

  return (
    <Stack gap="lg" className="max-w-2xl">
      <form onSubmit={handleSave} className="flex flex-col gap-4">
        {update.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save the license type</AlertTitle>
            <AlertDescription>{errorMessage(update.error)}</AlertDescription>
          </Alert>
        ) : null}
        <Card className="flex flex-col gap-4 p-5">
          <Field required>
            <FieldLabel>Name</FieldLabel>
            <FieldControl>
              <Input
                value={draft.name}
                onChange={(event) => edit({ name: event.target.value })}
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
                maxLength={1000}
              />
            </FieldControl>
          </Field>
        </Card>
        <SaveBar
          dirty={dirty}
          saving={update.isPending}
          onDiscard={discard}
          problem={draft.name.trim().length < 2 ? "Enter a name" : null}
        />
      </form>

      <DeleteSection
        name={licenseType.name}
        noun="license type"
        consequence="Licenses people already hold stay valid, but nobody can get a new one."
        onDelete={handleDelete}
      />
    </Stack>
  );
}
