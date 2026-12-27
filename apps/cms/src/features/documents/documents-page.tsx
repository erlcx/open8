import { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Input,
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
  TableRow
} from "@open8/ui";

import { useCreateDocument, useDocuments, useDocumentAudienceOptions } from "../../lib/documents";
import { errorMessage } from "@open8/api-client";
import { Audience } from "../../components/audience";
import { NewPostDialog } from "../../components/new-post-dialog";
import { formatDate } from "../../lib/format";
import { useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";

export function DocumentsPage() {
  const { viewer } = useCommunityContext();
  const query = useDocuments();
  const audience = useDocumentAudienceOptions({ enabled: viewer.canManageDocuments });
  const create = useCreateDocument();

  const [search, setSearch] = useSearchParamState("q", "", { replace: true });
  const [status, setStatus] = useSearchParamState("status", "all");

  const documents = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (query.data ?? []).filter((document) => {
      if (status !== "all" && document.status !== status) return false;
      if (!needle) return true;
      return (
        document.title.toLowerCase().includes(needle) ||
        (document.summary ?? "").toLowerCase().includes(needle)
      );
    });
  }, [query.data, search, status]);

  const { canManageDocuments } = viewer;

  return (
    <Stack gap="lg">
      <PageHeader
        title="Documents"
        count={query.data?.length ? documents.length : undefined}
        actions={
          query.data ? (
            <>
              {query.data.length > 0 ? (
                <Input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Code of Conduct"
                  className="w-full sm:w-56"
                  aria-label="Search documents"
                />
              ) : null}
              {/* Everyone else is only ever sent what's published. */}
              {canManageDocuments && query.data.length > 0 ? (
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger className="w-40" aria-label="Status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any status</SelectItem>
                    <SelectItem value="draft">Drafts</SelectItem>
                    <SelectItem value="published">Published</SelectItem>
                  </SelectContent>
                </Select>
              ) : null}
              {canManageDocuments ? (
                <NewPostDialog
                  noun="document"
                  listPath="/documents"
                  placeholder="Patrol policy"
                  create={create}
                />
              ) : null}
            </>
          ) : null
        }
      />

      {query.isPending ? (
        <LoadingState label="Loading documents…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState title="No documents yet" />
      ) : documents.length === 0 ? (
        <EmptyState title="No documents match" />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                {canManageDocuments ? <TableHead className="hidden sm:table-cell">Who can read it</TableHead> : null}
                <TableHead className="hidden sm:table-cell">Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {documents.map((document) => (
                <TableRow key={document.id}>
                  <TableCell>
                    <Link
                      to={`/documents/${document.slug}`}
                      className="group block rounded-sm py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex items-center gap-3">
                        <span className="font-semibold group-hover:underline">{document.title}</span>
                        {document.status === "draft" ? <Badge>Draft</Badge> : null}
                      </span>
                      {document.summary ? (
                        <span className="block text-[13px] text-muted-foreground">{document.summary}</span>
                      ) : null}
                    </Link>
                  </TableCell>
                  {canManageDocuments ? (
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      <Audience target={document} options={audience.data} />
                    </TableCell>
                  ) : null}
                  <TableCell className="hidden text-muted-foreground sm:table-cell">
                    {formatDate(document.updatedAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}
