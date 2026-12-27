import { Link } from "react-router-dom";
import { Database } from "lucide-react";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Forbidden,
  LoadingState,
  PageHeader,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@openten8/ui";

import { useDatasets } from "../../lib/datasets";
import { errorMessage, isForbidden } from "@openten8/api-client";
import type { DatasetListItem } from "../../lib/api";
import { useCommunityContext } from "../communities/community-layout";
import { DATASET_KIND_LABELS } from "./dataset-meta";
import { DatasetFormDialog } from "./dataset-form-dialog";

export function DatasetsPage() {
  const { community, viewer } = useCommunityContext();
  const query = useDatasets();

  if (!viewer.canReadDatasets) {
    return (
      <Forbidden
        requiredPermission="cms.records.datasets.read"
        description="You don't have permission to view this community's datasets."
      />
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Datasets"
        description="Penal code, 10-codes, and custom reference tables."
        actions={viewer.canManageDatasets ? <DatasetFormDialog /> : null}
      />

      {query.isPending ? (
        <LoadingState label="Loading datasets…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden requiredPermission="cms.records.datasets.read" />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : query.data.length === 0 ? (
        <EmptyState
          icon={<Database aria-hidden />}
          title="No datasets yet"
          description={
            viewer.canManageDatasets
              ? "Create a dataset, or seed the penal code and 10-codes from a starter template."
              : "Reference tables like the penal code and 10-codes will appear here."
          }
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dataset</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Entries</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.map((dataset) => (
                <DatasetRow key={dataset.id} dataset={dataset} />
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}

function DatasetRow({ dataset }: { dataset: DatasetListItem; }) {
  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/records/datasets/${dataset.slug}`}
          className="min-w-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="font-medium text-foreground hover:underline">{dataset.name}</span>
          {dataset.description ? (
            <span className="block truncate text-xs text-muted-foreground">{dataset.description}</span>
          ) : null}
        </Link>
      </TableCell>
      <TableCell>
        <Badge variant={dataset.kind === "custom" ? "neutral" : "info"}>
          {DATASET_KIND_LABELS[dataset.kind]}
        </Badge>
      </TableCell>
      <TableCell className="font-mono text-sm tabular-nums text-muted-foreground">{dataset.entryCount}</TableCell>
    </TableRow>
  );
}
