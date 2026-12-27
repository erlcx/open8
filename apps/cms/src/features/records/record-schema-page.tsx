import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { ErrorState, Forbidden, LoadingState, PageHeader, Stack } from "@open8/ui";

import { useDatasets } from "../../lib/datasets";
import { useRecordFields } from "../../lib/record-schemas";
import { errorMessage, isForbidden } from "@open8/api-client";
import { usePageTitle } from "../../lib/use-page-title";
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
  usePageTitle(valid ? `${RECORD_TYPE_BY_KEY[recordType].label} fields` : undefined);

  if (!valid) {
    return <ErrorState title="Unknown record type" description="This record type doesn't exist." />;
  }

  const meta = RECORD_TYPE_BY_KEY[recordType];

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
      <div>
        <Link
          to="/records/schemas"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden className="size-4" />
          Record schemas
        </Link>
        <PageHeader
          breadcrumb={meta.label}
          title={`${meta.label} fields`}
          description={meta.description}
          actions={
            viewer.canManageSchemas ? (
              <TemplatePickerDialog category="record_fields" recordType={recordType} />
            ) : null
          }
        />
      </div>

      {fields.isPending ? (
        <LoadingState label="Loading fields…" />
      ) : fields.isError ? (
        isForbidden(fields.error) ? (
          <Forbidden requiredPermission="cms.records.schema.read" />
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
