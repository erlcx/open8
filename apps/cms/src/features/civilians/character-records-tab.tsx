import { useState } from "react";
import { Pencil } from "lucide-react";
import {
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  SegmentedControl,
  SegmentedControlItem,
  Stack,
  StatusIndicator,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@open8/ui";

import type { CivilianRecord, FieldDefinition } from "../../lib/api";
import { useRecords } from "../../lib/records";
import { errorMessage } from "@open8/api-client";
import { columnFields, FieldCells, FieldHeads, FieldLine } from "./custom-fields";
import { CIVILIAN_RECORD_TYPES, recordStatus, type RecordTypeMeta } from "./record-status";
import { RecordFormDialog } from "./record-form-dialog";
import { formatDateTime } from "../../lib/format";

interface CharacterRecordsTabProps {
  characterId: string;
  /** Creating/editing records is staff-only (cms.records.manage). */
  canManage: boolean;
}

export function CharacterRecordsTab({ characterId, canManage }: CharacterRecordsTabProps) {
  const [activeType, setActiveType] = useState<RecordTypeMeta>(CIVILIAN_RECORD_TYPES[0]);

  return (
    <Stack gap="md">
      <SegmentedControl
        className="self-start"
        value={activeType.type}
        onValueChange={(value) => {
          const next = CIVILIAN_RECORD_TYPES.find((meta) => meta.type === value);
          if (next) setActiveType(next);
        }}
        aria-label="Record type"
      >
        {CIVILIAN_RECORD_TYPES.map((meta) => (
          <SegmentedControlItem key={meta.type} value={meta.type}>
            {meta.plural}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>

      <RecordsList
        // Remount per type so the list resets cleanly between tabs.
        key={activeType.type}
        characterId={characterId}
        recordTypeMeta={activeType}
        canManage={canManage}
      />
    </Stack>
  );
}

interface RecordsListProps {
  characterId: string;
  recordTypeMeta: RecordTypeMeta;
  canManage: boolean;
}

function RecordsList({ characterId, recordTypeMeta, canManage }: RecordsListProps) {
  const query = useRecords(recordTypeMeta.type, characterId);
  const fields = query.data?.fields ?? [];

  if (query.isPending) {
    return <LoadingState label={`Loading ${recordTypeMeta.plural.toLowerCase()}…`} />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  const records = query.data.records;
  const columns = columnFields(fields, records, 3);
  const add = (
    <RecordFormDialog characterId={characterId} recordTypeMeta={recordTypeMeta} fields={fields} />
  );

  return (
    <Stack gap="md">
      {canManage && records.length > 0 ? <div className="flex justify-end">{add}</div> : null}

      {records.length === 0 ? (
        <EmptyState
          title={`No ${recordTypeMeta.plural.toLowerCase()}`}
          action={canManage ? add : undefined}
        />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <FieldHeads columns={columns} />
                {recordTypeMeta.hasStatus ? <TableHead>Status</TableHead> : null}
                {canManage ? (
                  <TableHead className="w-px">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.map((record) => (
                <RecordRow
                  key={record.id}
                  record={record}
                  characterId={characterId}
                  recordTypeMeta={recordTypeMeta}
                  fields={fields}
                  columns={columns}
                  canManage={canManage}
                />
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}

interface RecordRowProps {
  record: CivilianRecord;
  characterId: string;
  recordTypeMeta: RecordTypeMeta;
  fields: FieldDefinition[];
  columns: FieldDefinition[];
  canManage: boolean;
}

function RecordRow({
  record,
  characterId,
  recordTypeMeta,
  fields,
  columns,
  canManage
}: RecordRowProps) {
  const status = recordStatus(record.status);

  return (
    <TableRow>
      <TableCell>
        <span className="whitespace-nowrap">{formatDateTime(record.occurredAt)}</span>
        <FieldLine columns={columns} values={record.values} />
      </TableCell>
      <FieldCells columns={columns} values={record.values} />
      {recordTypeMeta.hasStatus ? (
        <TableCell>
          {status ? <StatusIndicator tone={status.tone} label={status.label} className="font-normal" /> : null}
        </TableCell>
      ) : null}
      {canManage ? (
        <TableCell>
          <div className="flex items-center justify-end gap-1">
            <RecordFormDialog
              characterId={characterId}
              recordTypeMeta={recordTypeMeta}
              fields={fields}
              record={record}
              trigger={
                <IconButton
                  size="sm"
                  variant="ghost"
                  label={`Edit ${recordTypeMeta.label.toLowerCase()} of ${formatDateTime(record.occurredAt)}`}
                >
                  <Pencil />
                </IconButton>
              }
            />
          </div>
        </TableCell>
      ) : null}
    </TableRow>
  );
}
