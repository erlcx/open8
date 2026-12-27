import type { CivilianRecord, FieldDefinition } from "../../lib/api";
import { formatDate } from "../../lib/dates";
import { canUseModule } from "../../lib/modules";
import { paths } from "../../lib/paths";
import { useCad } from "../shell/cad-context";
import { RecordRow, RowDate } from "./record-list";
import { recordTypes } from "./record-types";
import { recordAmount, RecordStatus, RecordSummary } from "./shared";

/** A citation, warrant or arrest among everything else on one person. */
export function PersonRecordRow({ record, fields }: { record: CivilianRecord; fields: FieldDefinition[] }) {
  const access = useCad();
  const { noun, module } = recordTypes[record.recordType];
  const amount = recordAmount(fields, record.values);
  return (
    <RecordRow
      to={canUseModule(access, module) ? paths.record(record.recordType, record.id) : null}
      title={noun}
      detail={
        <>
          <RecordSummary fields={fields} values={record.values} />
          {amount ? `, ${amount}` : null}
        </>
      }
    >
      <RecordStatus type={record.recordType} status={record.status} />
      <RowDate>{formatDate(record.occurredAt)}</RowDate>
    </RecordRow>
  );
}
