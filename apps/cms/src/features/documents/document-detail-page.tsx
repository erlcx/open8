import { useState } from "react";
import { useParams } from "react-router-dom";
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  LoadingState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { DocumentDetail, DocumentVersion } from "../../lib/api";
import {
  useDeleteDocument,
  useDocument,
  useDocumentAudienceOptions,
  useDocumentVersions,
  useRestoreDocumentVersion,
  useUpdateDocument
} from "../../lib/documents";
import { Markdown, withoutTitle } from "../../components/markdown";
import { PostError, PostPage } from "../../components/post-page";
import { formatDate, formatDateTime } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { usePageTitle } from "../../lib/use-page-title";

export function DocumentDetailPage() {
  const { documentRef = "" } = useParams<{ documentRef: string }>();
  const query = useDocument(documentRef);
  usePageTitle(query.data?.title);

  if (query.isPending) return <LoadingState label="Loading document…" />;
  if (query.isError) {
    return <PostError query={query} noun="document" listPath="/documents" listLabel="Documents" />;
  }
  return <Document documentRef={documentRef} document={query.data} />;
}

function Document({ documentRef, document }: { documentRef: string; document: DocumentDetail }) {
  const update = useUpdateDocument(documentRef);
  const remove = useDeleteDocument(documentRef);
  const audienceOptions = useDocumentAudienceOptions({ enabled: document.canManage });
  // Restoring a version starts the editor over, or saving a leftover draft would undo it.
  const [restores, setRestores] = useState(0);

  return (
    <PostPage
      key={restores}
      post={document}
      noun="document"
      listPath="/documents"
      listLabel="Documents"
      update={update}
      remove={remove}
      audienceOptions={audienceOptions}
      byline={
        <>
          Updated {formatDate(document.updatedAt)}
          {document.updatedBy ? ` by ${document.updatedBy.displayName}` : null}
        </>
      }
      placeholder={"All members are expected to…\n\n## On patrol"}
      summaryHint="One line, shown under the title in the list."
      deleteConsequence="Every version goes with it, for good."
      history={
        <HistoryTab
          documentRef={documentRef}
          document={document}
          onRestored={() => setRestores((count) => count + 1)}
        />
      }
    />
  );
}

function HistoryTab({
  documentRef,
  document,
  onRestored
}: {
  documentRef: string;
  document: DocumentDetail;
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
    return <EmptyState title="No earlier versions" />;
  }

  return (
    <>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Version</TableHead>
              <TableHead className="hidden sm:table-cell">Edited by</TableHead>
              <TableHead className="hidden sm:table-cell">When</TableHead>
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
                  <span className="block text-[13px] text-muted-foreground sm:hidden">
                    {version.editedBy?.displayName}
                    <span className="block">{formatDateTime(version.createdAt)}</span>
                  </span>
                </TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">
                  {version.editedBy?.displayName}
                </TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">
                  {formatDateTime(version.createdAt)}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      aria-label={`View version ${version.version}`}
                      onClick={() => setViewing(version)}
                    >
                      View
                    </Button>
                    {version.version !== document.currentVersion ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Restore version ${version.version}`}
                        onClick={() =>
                          confirm({
                            title: `Restore version ${version.version}?`,
                            description: `Version ${document.currentVersion} stays in the history. Changes you haven't saved are lost.`,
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
              Version {viewing?.version}, {viewing ? formatDateTime(viewing.createdAt) : ""}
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
