import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Trash2 } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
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
import { useConfirm } from "../../lib/use-confirm";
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
        requiredPermission="cms.records.schema.read"
        description="You don't have permission to view this community's license types."
      />
    );
  }

  return (
    <Stack gap="lg">
      <div>
        <Link
          to="/records/license-types"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden className="size-4" />
          License types
        </Link>
        {query.data ? (
          <PageHeader eyebrow="License type" title={query.data.name} description={query.data.description ?? undefined} />
        ) : null}
      </div>

      {query.isPending ? (
        <LoadingState label="Loading license type…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden requiredPermission="cms.records.schema.read" />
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
  const { confirm, dialog } = useConfirm();
  const navigate = useNavigate();
  const update = useUpdateLicenseType(typeRef);
  const remove = useDeleteLicenseType(typeRef);

  const { draft, edit, dirty } = useDraft({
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
    <Stack gap="lg">
      <Card>
        <form onSubmit={handleSave} className="p-5">
          <Stack gap="md">
            {update.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save license type</AlertTitle>
                <AlertDescription>{errorMessage(update.error)}</AlertDescription>
              </Alert>
            ) : null}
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
            <div className="flex justify-end">
              <Button type="submit" loading={update.isPending} disabled={!dirty}>
                Save changes
              </Button>
            </div>
          </Stack>
        </form>
      </Card>

      <Card className="border-destructive/40">
        <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">Delete this license type</p>
            <p className="text-sm text-muted-foreground">
              Already-issued licenses keep their type, but no new ones can be issued.
            </p>
          </div>
          <Button
            variant="destructive"
            className="sm:shrink-0"
            onClick={() =>
              confirm({
                title: `Delete ${licenseType.name}?`,
                description: "This removes the license type and its field definitions.",
                confirmLabel: "Delete license type",
                destructive: true,
                onConfirm: handleDelete
              })
            }
          >
            <Trash2 aria-hidden />
            Delete license type
          </Button>
        </div>
      </Card>

      {dialog}
    </Stack>
  );
}
