import { Link } from "react-router-dom";
import {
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
} from "@open8/ui";

import { useDatasets } from "../../lib/datasets";
import { errorMessage, isForbidden } from "@open8/api-client";
import type { DatasetListItem } from "../../lib/api";
import { useCommunityContext } from "../communities/community-layout";
import { DatasetFormDialog } from "./dataset-form-dialog";

export function DatasetsPage() {
  const { viewer } = useCommunityContext();
  const query = useDatasets();

  if (!viewer.canReadDatasets) {
    return (
      <Forbidden
        description="You don't have permission to view this community's datasets."
      />
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        title="Datasets"
        count={query.data?.length}
        actions={viewer.canManageDatasets ? <DatasetFormDialog /> : null}
      />

      {query.isPending ? (
        <LoadingState label="Loading datasets…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : query.data.length === 0 ? (
        <EmptyState title="No datasets yet" />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Dataset</TableHead>
                <TableHead className="w-32">Entries</TableHead>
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

function DatasetRow({ dataset }: { dataset: DatasetListItem }) {
  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/records/datasets/${dataset.slug}`}
          className="group block rounded-sm py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="font-semibold group-hover:underline">{dataset.name}</span>
          {dataset.description ? (
            <span className="block text-[13px] text-muted-foreground">{dataset.description}</span>
          ) : null}
        </Link>
      </TableCell>
      <TableCell className="tabular-nums text-muted-foreground">{dataset.entryCount}</TableCell>
    </TableRow>
  );
}
