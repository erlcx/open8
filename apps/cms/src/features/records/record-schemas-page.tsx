import { Link } from "react-router-dom";
import {
  Badge,
  Card,
  Forbidden,
  PageHeader,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@open8/ui";

import { useRecordFields } from "../../lib/record-schemas";
import { useCommunityContext } from "../communities/community-layout";
import { RECORD_TYPES, type RecordTypeMeta } from "./record-types";

/**
 * Record schemas, datasets, and license types are three sibling screens one nav
 * click apart, and this one used to be a stack of chevron cards while the other
 * two were tables — the same kind of list, read three different ways. They're
 * all the table now.
 */
export function RecordSchemasPage() {
  const { community, viewer } = useCommunityContext();

  if (!viewer.canReadSchemas) {
    return (
      <Forbidden
        requiredPermission="cms.records.schema.read"
        description="You don't have permission to view this community's record schemas."
      />
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Record schemas"
        description="Configure the custom fields on each record type."
      />

      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Record type</TableHead>
              <TableHead>Fields</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {RECORD_TYPES.map((meta) => (
              <RecordTypeRow key={meta.type} meta={meta} />
            ))}
          </TableBody>
        </Table>
      </Card>
    </Stack>
  );
}

function RecordTypeRow({ meta }: { meta: RecordTypeMeta }) {
  const fields = useRecordFields(meta.type);
  const count = fields.data?.length;

  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/records/schemas/${meta.type}`}
          className="min-w-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="font-medium text-foreground hover:underline">{meta.label}</span>
          <span className="block truncate text-xs text-muted-foreground">{meta.description}</span>
        </Link>
      </TableCell>
      <TableCell>
        <Badge variant="neutral">
          {fields.isPending ? "…" : count === undefined ? "—" : `${count} field${count === 1 ? "" : "s"}`}
        </Badge>
      </TableCell>
    </TableRow>
  );
}
