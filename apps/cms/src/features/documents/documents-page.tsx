import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ScrollText, Search } from "lucide-react";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  PageHeader,
  SegmentedControl,
  SegmentedControlItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@openten8/ui";
import { documentStatuses, type DocumentStatus } from "@openten8/types";

import type { DocumentAudienceOptions, DocumentListItem } from "../../lib/api";
import { useDocuments, useDocumentAudienceOptions } from "../../lib/documents";
import { errorMessage } from "@openten8/api-client";
import { AudienceBadge } from "../../components/audience-badge";
import { formatDate } from "../../lib/format";
import { useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";
import { DocumentCreateDialog } from "./document-create-dialog";
import { documentStatusBadge, documentStatusLabel, documentVisibilityLabel } from "./document-meta";

type StatusFilter = "all" | DocumentStatus;

export function DocumentsPage() {
  const { community, viewer } = useCommunityContext();
  const query = useDocuments();
  // Audience targets are manager-only; a reader sees the generic label.
  const audience = useDocumentAudienceOptions({ enabled: viewer.canManageDocuments });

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

  const filtering = search.trim() !== "" || status !== "all";

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Documents"
        description="Write and share your community's policies, guides, and rules."
        actions={viewer.canManageDocuments ? <DocumentCreateDialog /> : null}
      />

      {query.data && query.data.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            value={status}
            onValueChange={(value) => value && setStatus(value as StatusFilter)}
          >
            <SegmentedControlItem value="all">All</SegmentedControlItem>
            {documentStatuses.map((value) => (
              <SegmentedControlItem key={value} value={value}>
                {documentStatusLabel[value]}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>

          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search policies and guides"
              className="pl-9"
              aria-label="Search documents"
            />
          </div>
        </div>
      ) : null}

      {query.isPending ? (
        <LoadingState label="Loading documents…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState
          icon={<ScrollText aria-hidden />}
          title={viewer.canManageDocuments ? "No documents yet" : "No documents shared with you"}
          description={
            viewer.canManageDocuments
              ? "Policies, guides, and rules you write will show up here."
              : "Policies and guides shared with you will show up here."
          }
        />
      ) : documents.length === 0 ? (
        <EmptyState
          icon={<ScrollText aria-hidden />}
          title="No documents match your filters"
          description="Try a different status or search term."
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Document</TableHead>
                <TableHead>Audience</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {documents.map((document) => (
                <DocumentRow
                  key={document.id}
                  document={document}
                  audience={audience.data}
                />
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {filtering && query.data && query.data.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          Showing {documents.length} of {query.data.length} documents.
        </p>
      ) : null}
    </Stack>
  );
}

function DocumentRow({
  document,
  audience
}: {
  document: DocumentListItem;
  audience: DocumentAudienceOptions | undefined;
}) {
  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/documents/${document.slug}`}
          className="min-w-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-center gap-2">
            <span className="font-medium text-foreground hover:underline">{document.title}</span>
            {document.status === "draft" ? (
              <Badge variant={documentStatusBadge.draft}>{documentStatusLabel.draft}</Badge>
            ) : null}
          </span>
          {document.summary ? (
            <span className="block truncate text-xs text-muted-foreground">{document.summary}</span>
          ) : null}
        </Link>
      </TableCell>
      <TableCell>
        <AudienceBadge
          target={document}
          options={audience}
          fallbackLabel={documentVisibilityLabel[document.visibility]}
        />
      </TableCell>
      <TableCell className="text-sm text-muted-foreground">
        {formatDate(document.updatedAt)}
        {document.updatedBy ? (
          <span className="block text-xs">by {document.updatedBy.displayName}</span>
        ) : null}
      </TableCell>
    </TableRow>
  );
}
