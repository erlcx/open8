import { Link, useNavigate } from "react-router-dom";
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

import type { LicenseType } from "../../lib/api";
import { useLicenseTypes } from "../../lib/licenses";
import { errorMessage, isForbidden } from "@open8/api-client";
import { useCommunityContext } from "../communities/community-layout";
import { TemplatePickerDialog } from "../records/template-picker-dialog";
import { LicenseTypeFormDialog } from "./license-type-form-dialog";

export function LicenseTypesPage() {
  const { viewer } = useCommunityContext();
  const navigate = useNavigate();
  const query = useLicenseTypes();

  if (!viewer.canReadSchemas) {
    return (
      <Forbidden
        description="You don't have permission to view this community's license types."
      />
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        title="License types"
        count={query.data?.length}
        actions={
          viewer.canManageSchemas ? (
            <>
              <TemplatePickerDialog
                category="license_type"
                onApplied={(result) => {
                  if (result.licenseType) {
                    navigate(`/records/license-types/${result.licenseType.slug}`);
                  }
                }}
              />
              <LicenseTypeFormDialog />
            </>
          ) : null
        }
      />

      {query.isPending ? (
        <LoadingState label="Loading license types…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : query.data.length === 0 ? (
        <EmptyState title="No license types yet" />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>License type</TableHead>
                <TableHead className="w-32">Fields</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.map((licenseType) => (
                <LicenseTypeRow key={licenseType.id} licenseType={licenseType} />
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}

function LicenseTypeRow({ licenseType }: { licenseType: LicenseType }) {
  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/records/license-types/${licenseType.slug}`}
          className="group block rounded-sm py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="font-semibold group-hover:underline">{licenseType.name}</span>
          {licenseType.description ? (
            <span className="block text-[13px] text-muted-foreground">{licenseType.description}</span>
          ) : null}
        </Link>
      </TableCell>
      <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">
        {licenseType.fieldCount ?? 0}
      </TableCell>
    </TableRow>
  );
}
