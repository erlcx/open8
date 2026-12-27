import { useState } from "react";
import { Pencil, ScrollText } from "lucide-react";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  SegmentedControl,
  SegmentedControlItem,
  Stack,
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
import { customFieldSummary } from "./custom-fields";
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

  return (
    <Stack gap="md">
      {canManage ? (
        <div className="flex justify-end">
          <RecordFormDialog
            characterId={characterId}
            recordTypeMeta={recordTypeMeta}
            fields={fields}
          />
        </div>
      ) : null}

      {records.length === 0 ? (
        <EmptyState
          icon={<ScrollText aria-hidden />}
          title={`No ${recordTypeMeta.plural.toLowerCase()}`}
          description={
            canManage
              ? `This character has no ${recordTypeMeta.plural.toLowerCase()} on record.`
              : `You have no ${recordTypeMeta.plural.toLowerCase()} on record.`
          }
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                {recordTypeMeta.hasStatus ? <TableHead>Status</TableHead> : null}
                <TableHead>Details</TableHead>
                {canManage ? <TableHead className="w-px text-right">Actions</TableHead> : null}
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
  canManage: boolean;
}

function RecordRow({
  record,
  characterId,
  recordTypeMeta,
  fields,
  canManage
}: RecordRowProps) {
  const status = recordStatus(record.status);
  const summary = customFieldSummary(fields, record.values);

  return (
    <TableRow>
      <TableCell className="text-sm text-muted-foreground">{formatDateTime(record.occurredAt)}</TableCell>
      {recordTypeMeta.hasStatus ? (
        <TableCell>{status ? <Badge variant={status.variant}>{status.label}</Badge> : "—"}</TableCell>
      ) : null}
      <TableCell className="max-w-md">
        <span className="block truncate text-sm text-muted-foreground">{summary || "—"}</span>
      </TableCell>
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
