import { Link } from "react-router-dom";
import {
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

export function RecordSchemasPage() {
  const { viewer } = useCommunityContext();

  if (!viewer.canReadSchemas) {
    return (
      <Forbidden description="Your ranks don't let you see the record forms." />
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader title="Record forms" />

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Form</TableHead>
              <TableHead className="w-24">Fields</TableHead>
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

  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/settings/record-forms/${meta.type}`}
          className="group block rounded-sm py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="font-semibold group-hover:underline">{meta.label}</span>
          {fields.data ? (
            <span className="line-clamp-2 text-[13px] text-muted-foreground">
              {fields.data.map((field) => field.label).join(", ")}
            </span>
          ) : null}
        </Link>
      </TableCell>
      <TableCell className="tabular-nums text-muted-foreground">
        {fields.isError ? <span className="text-destructive">Couldn't load</span> : fields.data?.length}
      </TableCell>
    </TableRow>
  );
}
