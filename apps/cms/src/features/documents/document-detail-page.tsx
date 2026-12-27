import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Badge,
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
  SaveBar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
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
  TabsTrigger,
  useToast
} from "@open8/ui";
import type { DocumentStatus } from "@open8/types";

import type { DocumentAudienceOptions, DocumentDetail, DocumentVersion } from "../../lib/api";
import {
  useDeleteDocument,
  useDocument,
  useDocumentAudienceOptions,
  useDocumentVersions,
  useRestoreDocumentVersion,
  useUpdateDocument
} from "../../lib/documents";
import { errorMessage, isForbidden } from "@open8/api-client";
import { Audience, AudienceFields, audienceOnly, audienceProblem } from "../../components/audience";
import { BackLink } from "../../components/back-link";
import { DeleteSection } from "../../components/delete-section";
import { Markdown, withoutTitle } from "../../components/markdown";
import { MarkdownEditor } from "../../components/markdown-editor";
import { formatDate, formatDateTime } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";

export function DocumentDetailPage() {
  const { documentRef = "" } = useParams<{ documentRef: string }>();
  const query = useDocument(documentRef);
  usePageTitle(query.data?.title);
  const audience = useDocumentAudienceOptions({
    enabled: Boolean(query.data?.canManage)
  });

  return (
    <Stack gap="lg">
      {query.data ? (
        <PageHeader
          breadcrumb={<BackLink to="/documents">Documents</BackLink>}
          title={query.data.title}
          description={query.data.summary}
          actions={
            query.data.canManage ? (
              <DocumentActions documentRef={documentRef} document={query.data} audience={audience.data} />
            ) : null
          }
        />
      ) : null}

      {query.isPending ? (
        <LoadingState label="Loading document…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden description="You don't have access to this document." />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : (
        <DocumentTabs documentRef={documentRef} document={query.data} />
      )}
    </Stack>
  );
}

function DocumentActions({
  documentRef,
  document,
  audience
}: {
  documentRef: string;
  document: DocumentDetail;
  audience: DocumentAudienceOptions | undefined;
}) {
  const { viewer } = useCommunityContext();
  const { toast } = useToast();
  const update = useUpdateDocument(documentRef);
  const isDraft = document.status === "draft";

  return (
    <>
      {isDraft ? <Badge variant="neutral">Draft</Badge> : null}
      <span className="text-sm text-muted-foreground">
        <Audience target={document} options={audience} />
      </span>
      {viewer.canReadAudit ? (
        <Button asChild variant="ghost" size="sm">
          <Link to={`/settings/activity?objectId=${document.id}`}>View in audit log</Link>
        </Button>
      ) : null}
      {isDraft ? (
        <Button
          loading={update.isPending}
          onClick={() =>
            update.mutate(
              { status: "published" },
              {
                onSuccess: () => toast({ title: "Document published", variant: "success" }),
                onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
              }
            )
          }
        >
          Publish
        </Button>
      ) : null}
    </>
  );
}

function DocumentTabs({
  documentRef,
  document
}: {
  documentRef: string;
  document: DocumentDetail;
}) {
  const canManage = document.canManage;
  // A new document has nothing to read yet, so whoever made it starts by writing.
  const defaultTab = canManage && !document.body.trim() ? "edit" : "content";
  // Restoring a version starts the editor over, or saving a leftover draft would undo it.
  const [restores, setRestores] = useState(0);
  return (
    <Tabs defaultValue={defaultTab}>
      <TabsList>
        <TabsTrigger value="content">Document</TabsTrigger>
        {canManage ? <TabsTrigger value="edit">Edit</TabsTrigger> : null}
        {canManage ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
        <TabsTrigger value="history">History</TabsTrigger>
      </TabsList>

      <TabsContent value="content">
        <ContentTab document={document} />
      </TabsContent>

      {/* `forceMount` keeps unsaved text while another tab is open. Radix then leaves hiding it to us. */}
      {canManage ? (
        <TabsContent value="edit" forceMount className="data-[state=inactive]:hidden">
          <EditTab key={restores} documentRef={documentRef} document={document} />
        </TabsContent>
      ) : null}

      {canManage ? (
        <TabsContent value="settings" forceMount className="data-[state=inactive]:hidden">
          <SettingsTab documentRef={documentRef} document={document} />
        </TabsContent>
      ) : null}

      <TabsContent value="history">
        <HistoryTab
          documentRef={documentRef}
          document={document}
          canManage={canManage}
          onRestored={() => setRestores((count) => count + 1)}
        />
      </TabsContent>
    </Tabs>
  );
}

/** The text itself, on something like a page. */
function ContentTab({ document }: { document: DocumentDetail }) {
  const text = withoutTitle(document.body, document.title).trim();
  return (
    <Card className="max-w-3xl px-5 py-6 sm:px-10 sm:py-9">
      {text ? <Markdown>{text}</Markdown> : <p className="text-muted-foreground">Nothing written yet.</p>}
      <p className="mt-8 text-[13px] text-muted-foreground">
        Version {document.currentVersion}, {formatDate(document.updatedAt)}
        {document.updatedBy ? ` by ${document.updatedBy.displayName}` : null}
      </p>
    </Card>
  );
}

function EditTab({
  documentRef,
  document
}: {
  documentRef: string;
  document: DocumentDetail;
}) {
  const { toast } = useToast();
  const update = useUpdateDocument(documentRef);

  const { draft, edit, discard, dirty } = useDraft({
    title: document.title,
    summary: document.summary ?? "",
    body: document.body
  });
  useUnsavedChanges(dirty);

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const next = { ...draft, title: draft.title.trim(), summary: draft.summary.trim() };
    edit(next);
    update.mutate(
      { ...next, summary: next.summary || null },
      { onSuccess: () => toast({ title: "Document saved", variant: "success" }) }
    );
  }

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-4">
      {update.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't save the document</AlertTitle>
          <AlertDescription>{errorMessage(update.error)}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
        <Field required>
          <FieldLabel>Title</FieldLabel>
          <FieldControl>
            <Input
              value={draft.title}
              onChange={(event) => edit({ title: event.target.value })}
              maxLength={200}
              required
            />
          </FieldControl>
        </Field>
        <Field>
          <FieldLabel>Summary</FieldLabel>
          <FieldControl>
            <Input
              value={draft.summary}
              onChange={(event) => edit({ summary: event.target.value })}
              maxLength={2000}
            />
          </FieldControl>
        </Field>
      </div>

      <MarkdownEditor
        value={draft.body}
        onChange={(body) => edit({ body })}
        placeholder={"All members are expected to…\n\n## On patrol"}
      />

      <SaveBar
        dirty={dirty}
        saving={update.isPending}
        onDiscard={discard}
        problem={draft.title.trim().length < 2 ? "Enter a title" : null}
      />
    </form>
  );
}

function SettingsTab({
  documentRef,
  document
}: {
  documentRef: string;
  document: DocumentDetail;
}) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const update = useUpdateDocument(documentRef);
  const remove = useDeleteDocument(documentRef);
  const options = useDocumentAudienceOptions();

  const { draft, edit, discard, dirty } = useDraft({
    status: document.status,
    visibility: document.visibility,
    departmentId: document.departmentId ?? "",
    visibleRankIds: document.visibleRankIds
  });
  useUnsavedChanges(dirty);
  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const next = audienceOnly(draft);
    edit(next);
    update.mutate(
      { ...next, departmentId: next.departmentId || null },
      { onSuccess: () => toast({ title: "Settings saved", variant: "success" }) }
    );
  }

  async function handleDelete() {
    await remove.mutateAsync(undefined);
    toast({ title: `Deleted ${document.title}`, variant: "success" });
    navigate("/documents", alreadySaved);
  }

  return (
    <Stack gap="lg" className="max-w-2xl">
      <form onSubmit={handleSave} className="flex flex-col gap-4">
        {update.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save the settings</AlertTitle>
            <AlertDescription>{errorMessage(update.error)}</AlertDescription>
          </Alert>
        ) : null}
        <Card className="flex flex-col gap-4 p-5">
          <Field>
            <FieldLabel>Status</FieldLabel>
            <Select
              value={draft.status}
              onValueChange={(value) => edit({ status: value as DocumentStatus })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="published">Published</SelectItem>
              </SelectContent>
            </Select>
            {draft.status === "draft" ? (
              <FieldDescription>Only staff see a draft.</FieldDescription>
            ) : null}
          </Field>
          <AudienceFields
            draft={draft}
            edit={edit}
            options={options.data}
            error={options.error}
            noun="documents"
          />
        </Card>
        <SaveBar
          dirty={dirty}
          saving={update.isPending}
          onDiscard={discard}
          problem={audienceProblem(draft)}
        />
      </form>

      <DeleteSection
        name={document.title}
        noun="document"
        consequence="Every version goes with it, for good."
        onDelete={handleDelete}
      />
    </Stack>
  );
}

function HistoryTab({
  documentRef,
  document,
  canManage,
  onRestored
}: {
  documentRef: string;
  document: DocumentDetail;
  canManage: boolean;
  onRestored: () => void;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const query = useDocumentVersions(documentRef);
  const restore = useRestoreDocumentVersion(documentRef);
  const [viewing, setViewing] = useState<DocumentVersion | null>(null);

  async function handleRestore(version: DocumentVersion) {
    await restore.mutateAsync(version.version);
    onRestored();
    toast({ title: `Restored version ${version.version}`, variant: "success" });
  }

  if (query.isPending) {
    return <LoadingState label="Loading history…" />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }
  if (query.data.length === 0) {
    return (
      <EmptyState title="No earlier versions" />
    );
  }

  return (
    <>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Version</TableHead>
              <TableHead className="hidden sm:table-cell">Edited by</TableHead>
              <TableHead>When</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.data.map((version) => (
              <TableRow key={version.id}>
                <TableCell>
                  <span className="font-semibold">Version {version.version}</span>
                  {version.version === document.currentVersion ? (
                    <span className="ml-2 text-muted-foreground">Current</span>
                  ) : null}
                </TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">
                  {version.editedBy?.displayName}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDateTime(version.createdAt)}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={`View version ${version.version}`}
                      onClick={() => setViewing(version)}
                    >
                      View
                    </Button>
                    {canManage && version.version !== document.currentVersion ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Restore version ${version.version}`}
                        onClick={() =>
                          confirm({
                            title: `Restore version ${version.version}?`,
                            description: `Version ${document.currentVersion} stays in the history. Unsaved changes in the editor are lost.`,
                            confirmLabel: `Restore version ${version.version}`,
                            onConfirm: () => handleRestore(version)
                          })
                        }
                        loading={restore.isPending && restore.variables === version.version}
                      >
                        Restore
                      </Button>
                    ) : null}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="max-h-[80vh] overflow-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{viewing?.title}</DialogTitle>
            <DialogDescription>
              Version {viewing?.version} · {viewing ? formatDateTime(viewing.createdAt) : ""}
            </DialogDescription>
          </DialogHeader>
          {viewing?.body.trim() ? (
            <Markdown>{withoutTitle(viewing.body, viewing.title)}</Markdown>
          ) : (
            <p className="text-muted-foreground">Nothing was written yet.</p>
          )}
        </DialogContent>
      </Dialog>

      {dialog}
    </>
  );
}
