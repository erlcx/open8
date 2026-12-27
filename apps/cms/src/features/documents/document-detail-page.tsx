import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { FileText, History, RotateCcw, Trash2 } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  Card,
  Checkbox,
  Combobox,
  DescriptionItem,
  DescriptionList,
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
  Label,
  LoadingState,
  PageHeader,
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
  Textarea,
  useToast
} from "@open8/ui";
import type { DocumentStatus, DocumentVisibility } from "@open8/types";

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
import { AudienceBadge } from "../../components/audience-badge";
import { Markdown } from "../../components/markdown";
import { formatDate, formatDateTime } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import {
  documentStatusBadge,
  documentStatusLabel,
  documentVisibilityHint,
  documentVisibilityLabel
} from "./document-meta";

export function DocumentDetailPage() {
  const { viewer } = useCommunityContext();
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
          eyebrow={
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbLink asChild>
                    <Link to="/documents">Documents</Link>
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage>{query.data.title}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          }
          title={query.data.title}
          description={query.data.summary ?? undefined}
          actions={
            <div className="flex items-center gap-2">
              <AudienceBadge
                target={query.data}
                options={audience.data}
                fallbackLabel={documentVisibilityLabel[query.data.visibility]}
              />
              {query.data.canManage ? (
                <>
                  <Badge variant={documentStatusBadge[query.data.status]}>
                    {documentStatusLabel[query.data.status]}
                  </Badge>
                  {viewer.canReadAudit ? (
                    <Button asChild variant="ghost" size="sm">
                      <Link to={`/audit?objectId=${query.data.id}`}>
                        <History aria-hidden />
                        View in audit log
                      </Link>
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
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
        <DocumentTabs
          documentRef={documentRef}
          document={query.data}
          audience={audience.data}
        />
      )}
    </Stack>
  );
}

function DocumentTabs({
  documentRef,
  document,
  audience
}: {
  documentRef: string;
  document: DocumentDetail;
  audience: DocumentAudienceOptions | undefined;
}) {
  const canManage = document.canManage;
  // A freshly created document is empty — drop managers straight into the editor.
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
        <ContentTab document={document} audience={audience} />
      </TabsContent>

      {/*
        `forceMount` on the two editing tabs: Radix unmounts inactive content, and
        both of these hold an unsaved draft in local state — switching to History
        to check a version used to throw a 100k-character body away. Radix only
        sets `hidden` on a panel it unmounts, so a force-mounted one has to be
        hidden here or every tab renders at once.
      */}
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

function ContentTab({
  document,
  audience
}: {
  document: DocumentDetail;
  audience: DocumentAudienceOptions | undefined;
}) {
  return (
    <Stack gap="md">
      <Card className="p-6">
        {document.body.trim() ? (
          <Markdown>{document.body}</Markdown>
        ) : (
          <p className="text-sm text-muted-foreground">This document has no content yet.</p>
        )}
      </Card>

      <Card className="p-5">
        <DescriptionList columns={2}>
          <DescriptionItem term="Audience">
            <AudienceBadge
              target={document}
              options={audience}
              fallbackLabel={documentVisibilityLabel[document.visibility]}
            />
            {document.canManage ? (
              <span className="mt-1 block text-xs text-muted-foreground">
                {documentVisibilityHint[document.visibility]}
              </span>
            ) : null}
          </DescriptionItem>
          <DescriptionItem term="Version">Version {document.currentVersion}</DescriptionItem>
          <DescriptionItem term="Last updated">
            {formatDateTime(document.updatedAt)}
            {document.updatedBy ? (
              <span className="block text-xs text-muted-foreground">by {document.updatedBy.displayName}</span>
            ) : null}
          </DescriptionItem>
          <DescriptionItem term="Created">
            {formatDate(document.createdAt)}
            {document.createdBy ? (
              <span className="block text-xs text-muted-foreground">by {document.createdBy.displayName}</span>
            ) : null}
          </DescriptionItem>
        </DescriptionList>
      </Card>
    </Stack>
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

  const { draft, edit, dirty } = useDraft({
    title: document.title,
    summary: document.summary ?? "",
    body: document.body
  });
  useUnsavedChanges(dirty);

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const next = { ...draft, title: draft.title.trim(), summary: draft.summary.trim() };
    if (next.title.length < 2) return;
    edit(next);
    update.mutate(
      { ...next, summary: next.summary || null },
      { onSuccess: () => toast({ title: "Document saved", variant: "success" }) }
    );
  }

  return (
    <form onSubmit={handleSave}>
      <Stack gap="md">
        {update.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save document</AlertTitle>
            <AlertDescription>{errorMessage(update.error)}</AlertDescription>
          </Alert>
        ) : null}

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
            <Textarea
              value={draft.summary}
              onChange={(event) => edit({ summary: event.target.value })}
              rows={2}
              maxLength={2000}
            />
          </FieldControl>
        </Field>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="document-body">Body</Label>
          <p className="text-xs text-muted-foreground">Supports markdown.</p>
          <div className="grid gap-4 lg:grid-cols-2">
            <Textarea
              id="document-body"
              value={draft.body}
              onChange={(event) => edit({ body: event.target.value })}
              rows={20}
              maxLength={100000}
              className="font-mono text-xs"
              placeholder={"# Code of conduct\n\nAll members are expected to…"}
            />
            <Card className="max-h-[34rem] overflow-auto p-4">
              {draft.body.trim() ? (
                <Markdown>{draft.body}</Markdown>
              ) : (
                <p className="text-sm text-muted-foreground">Preview shows up here as you type.</p>
              )}
            </Card>
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit" loading={update.isPending} disabled={!dirty}>
            Save changes
          </Button>
        </div>
      </Stack>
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
  const { confirm, dialog } = useConfirm();
  const navigate = useNavigate();
  const update = useUpdateDocument(documentRef);
  const remove = useDeleteDocument(documentRef);
  const options = useDocumentAudienceOptions();

  const { draft, edit, dirty } = useDraft({
    status: document.status,
    visibility: document.visibility,
    departmentId: document.departmentId ?? "",
    visibleRankIds: document.visibleRankIds
  });
  useUnsavedChanges(dirty);
  const { visibility, departmentId, visibleRankIds: rankIds } = draft;
  const [error, setError] = useState<string | undefined>(undefined);

  function toggleRank(id: string, checked: boolean) {
    edit({ visibleRankIds: checked ? [...rankIds, id] : rankIds.filter((rankId) => rankId !== id) });
  }

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (visibility === "department" && !departmentId) {
      setError("Choose the department that can read this.");
      return;
    }
    if (visibility === "rank" && rankIds.length === 0) {
      setError("Choose at least one rank that can read this.");
      return;
    }
    setError(undefined);

    const next = {
      ...draft,
      departmentId: visibility === "department" ? departmentId : "",
      visibleRankIds: visibility === "rank" ? rankIds : []
    };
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
    <Stack gap="lg">
      <Card>
        <form onSubmit={handleSave} className="p-5">
          <Stack gap="md">
            {update.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save settings</AlertTitle>
                <AlertDescription>{errorMessage(update.error)}</AlertDescription>
              </Alert>
            ) : null}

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
                  <SelectItem value="draft">Draft — visible only to staff</SelectItem>
                  <SelectItem value="published">Published — visible to its audience</SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription>Drafts stay hidden from members until you publish.</FieldDescription>
            </Field>

            <Field>
              <FieldLabel>Who can read this</FieldLabel>
              <Select
                value={visibility}
                onValueChange={(value) => {
                  edit({ visibility: value as DocumentVisibility });
                  setError(undefined);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="members">{documentVisibilityLabel.members}</SelectItem>
                  <SelectItem value="department">{documentVisibilityLabel.department}</SelectItem>
                  <SelectItem value="rank">{documentVisibilityLabel.rank}</SelectItem>
                  <SelectItem value="staff">{documentVisibilityLabel.staff}</SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription>{documentVisibilityHint[visibility]}</FieldDescription>
            </Field>

            {visibility === "department" ? (
              <Field required error={error && !departmentId ? error : undefined}>
                <FieldLabel>Department</FieldLabel>
                <Combobox
                  options={(options.data?.departments ?? []).map((department) => ({
                    value: department.id,
                    label: department.name,
                    iconUrl: department.iconUrl
                  }))}
                  value={departmentId}
                  onChange={(value) => {
                    edit({ departmentId: value });
                    setError(undefined);
                  }}
                  placeholder={options.isPending ? "Loading departments…" : "Choose a department"}
                  searchPlaceholder="Search departments"
                  emptyText="No departments"
                  disabled={options.isPending}
                  aria-label="Select a department"
                />
              </Field>
            ) : null}

            {visibility === "rank" ? (
              <Field error={error && rankIds.length === 0 ? error : undefined}>
                <FieldLabel>Ranks</FieldLabel>
                <RankChecklist
                  ranks={options.data?.ranks ?? []}
                  loading={options.isPending}
                  selected={rankIds}
                  onToggle={toggleRank}
                />
              </Field>
            ) : null}

            <div className="flex justify-end">
              <Button type="submit" loading={update.isPending} disabled={!dirty}>
                Save settings
              </Button>
            </div>
          </Stack>
        </form>
      </Card>

      <Card className="border-destructive/40">
        <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">Delete this document</p>
            <p className="text-sm text-muted-foreground">
              The document and its version history are removed. This can't be undone.
            </p>
          </div>
          <Button
            variant="destructive"
            className="sm:shrink-0"
            onClick={() =>
              confirm({
                title: `Delete ${document.title}?`,
                description: "This removes the document and its full version history.",
                confirmLabel: "Delete document",
                destructive: true,
                onConfirm: handleDelete
              })
            }
          >
            <Trash2 aria-hidden />
            Delete document
          </Button>
        </div>
      </Card>

      {dialog}
    </Stack>
  );
}

function RankChecklist({
  ranks,
  loading,
  selected,
  onToggle
}: {
  ranks: { id: string; name: string; departmentName: string | null }[];
  loading: boolean;
  selected: string[];
  onToggle: (id: string, checked: boolean) => void;
}) {
  if (loading) {
    return <LoadingState label="Loading ranks…" />;
  }
  if (ranks.length === 0) {
    return (
      <p className="rounded-md border border-border px-4 py-3 text-sm text-muted-foreground">
        No ranks yet — add some first, or pick a different audience.
      </p>
    );
  }

  return (
    <div className="divide-y divide-border rounded-md border border-border">
      {ranks.map((rank) => (
        <label
          key={rank.id}
          className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-muted/40"
        >
          <Checkbox
            checked={selected.includes(rank.id)}
            onCheckedChange={(checked) => onToggle(rank.id, checked === true)}
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium text-foreground">{rank.name}</span>
            <span className="block text-xs text-muted-foreground">
              {rank.departmentName ?? "Community-wide rank"}
            </span>
          </span>
        </label>
      ))}
    </div>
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
      <EmptyState
        icon={<FileText aria-hidden />}
        title="No version history"
        description="Past versions show up here as the document is edited."
      />
    );
  }

  return (
    <>
      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Version</TableHead>
              <TableHead>Edited by</TableHead>
              <TableHead>When</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.data.map((version) => (
              <TableRow key={version.id}>
                <TableCell className="font-medium text-foreground">
                  Version {version.version}
                  {version.version === document.currentVersion ? (
                    <Badge variant="info" className="ml-2">
                      Current
                    </Badge>
                  ) : null}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {version.editedBy?.displayName ?? "—"}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {formatDateTime(version.createdAt)}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="outline"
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
                            description: `This replaces version ${document.currentVersion}, which is kept in history, and discards unsaved changes in the editor.`,
                            confirmLabel: `Restore version ${version.version}`,
                            onConfirm: () => handleRestore(version)
                          })
                        }
                        loading={restore.isPending && restore.variables === version.version}
                      >
                        <RotateCcw aria-hidden />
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
            <Markdown>{viewing.body}</Markdown>
          ) : (
            <p className="text-sm text-muted-foreground">This version had no content.</p>
          )}
        </DialogContent>
      </Dialog>

      {dialog}
    </>
  );
}
