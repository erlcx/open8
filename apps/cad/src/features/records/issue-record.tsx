import { useQuery } from "@tanstack/react-query";
import { ErrorState, LoadingState } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { api, type LeoRecord, type LeoRecordType } from "../../lib/api";
import { FormDialog } from "./form-dialog";
import { RecordForm } from "./record-form-dialog";
import { recordTypes } from "./record-types";

/** Write a citation, arrest or warrant against someone, from wherever they were looked up. */
export function IssueRecordDialog({
  type,
  character,
  onClose,
  onSaved
}: {
  /** Closed while null. */
  type: LeoRecordType | null;
  character: { id: string; displayName: string };
  onClose: () => void;
  onSaved?: (record: LeoRecord) => void;
}) {
  return (
    <FormDialog open={type !== null} onClose={onClose} title={type ? recordTypes[type].issueLabel : ""}>
      {type ? (
        <IssueForm
          type={type}
          character={character}
          onClose={onClose}
          onSaved={(record) => {
            onSaved?.(record);
            onClose();
          }}
        />
      ) : null}
    </FormDialog>
  );
}

function IssueForm({
  type,
  character,
  onClose,
  onSaved
}: {
  type: LeoRecordType;
  character: { id: string; displayName: string };
  onClose: () => void;
  onSaved: (record: LeoRecord) => void;
}) {
  const schema = useQuery({
    queryKey: ["cad", "records", type, "fields"],
    // The fields come with the list; one person's is a short one.
    queryFn: async () => (await api.listRecords(type, { characterId: character.id })).fields
  });

  if (schema.isPending) return <LoadingState />;
  if (schema.isError) {
    return (
      <ErrorState
        title="Couldn't open the form"
        description={errorMessage(schema.error)}
        onRetry={() => void schema.refetch()}
      />
    );
  }
  return (
    <RecordForm
      recordType={type}
      fields={schema.data}
      lockedCharacter={character}
      onSaved={onSaved}
      onCancel={onClose}
    />
  );
}
