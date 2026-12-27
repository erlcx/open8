import { useParams } from "react-router-dom";
import { ErrorState, Forbidden, LoadingState, PageHeader, Stack } from "@open8/ui";

import { useDatasets } from "../../lib/datasets";
import { useRecordFields } from "../../lib/record-schemas";
import { errorMessage, isForbidden } from "@open8/api-client";
import { usePageTitle } from "../../lib/use-page-title";
import { BackLink } from "../../components/back-link";
import { useCommunityContext } from "../communities/community-layout";
import { FieldsEditor } from "./fields-editor";
import { RECORD_TYPE_BY_KEY, isFirstClassRecordType } from "./record-types";
import { TemplatePickerDialog } from "./template-picker-dialog";

export function RecordSchemaPage() {
  const { viewer } = useCommunityContext();
  const { recordType } = useParams<{ recordType: string }>();
  const valid = isFirstClassRecordType(recordType);
  // Hooks must run unconditionally; fall back to a valid type for the query when
  // the URL is bad (the invalid case bails out just below).
  const fields = useRecordFields(valid ? recordType : "character");
  const datasets = useDatasets();
  usePageTitle(valid ? `${RECORD_TYPE_BY_KEY[recordType].label} form` : undefined);

  if (!valid) {
    return <ErrorState title="There's no form like that" />;
  }

  const meta = RECORD_TYPE_BY_KEY[recordType];

  if (!viewer.canReadSchemas) {
    return (
      <Forbidden description="Your ranks don't let you see the record forms." />
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={<BackLink to="/settings/record-forms">Record forms</BackLink>}
        title={`${meta.label} form`}
        actions={
          viewer.canManageSchemas ? (
            <TemplatePickerDialog category="record_fields" recordType={recordType} />
          ) : null
        }
      />

      {fields.isPending ? (
        <LoadingState label="Loading fields…" />
      ) : fields.isError ? (
        isForbidden(fields.error) ? (
          <Forbidden />
        ) : (
          <ErrorState description={errorMessage(fields.error)} onRetry={() => fields.refetch()} />
        )
      ) : (
        <FieldsEditor
          scope={{ kind: "record", recordType }}
          fields={fields.data}
          datasets={datasets.data ?? []}
          canManage={viewer.canManageSchemas}
        />
      )}
    </Stack>
  );
}
