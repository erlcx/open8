import { Link, useNavigate } from "react-router-dom";
import { BadgeCheck } from "lucide-react";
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
} from "@openten8/ui";

import type { LicenseType } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { useLicenseTypes } from "../../lib/licenses";
import { errorMessage, isForbidden } from "@openten8/api-client";
import { useCommunityContext } from "../communities/community-layout";
import { TemplatePickerDialog } from "../records/template-picker-dialog";
import { LicenseTypeFormDialog } from "./license-type-form-dialog";

export function LicenseTypesPage() {
  const { community, viewer } = useCommunityContext();
  const navigate = useNavigate();
  const query = useLicenseTypes();

  if (!viewer.canReadSchemas) {
    return (
      <Forbidden
        requiredPermission="cms.records.schema.read"
        description="You don't have permission to view this community's license types."
      />
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="License types"
        description="Define the licenses your community issues, like a Driver's License or CCW."
        actions={
          viewer.canManageSchemas ? (
            <div className="flex flex-wrap gap-2">
              <TemplatePickerDialog
                category="license_type"
                onApplied={(result) => {
                  if (result.licenseType) {
                    navigate(`/records/license-types/${result.licenseType.slug}`);
                  }
                }}
              />
              <LicenseTypeFormDialog />
            </div>
          ) : null
        }
      />

      {query.isPending ? (
        <LoadingState label="Loading license types…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden requiredPermission="cms.records.schema.read" />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : query.data.length === 0 ? (
        <EmptyState
          icon={<BadgeCheck aria-hidden />}
          title="No license types yet"
          description={
            viewer.canManageSchemas
              ? "Create a license type, then define the fields it captures."
              : "License types will appear here once defined."
          }
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>License type</TableHead>
                <TableHead className="w-px whitespace-nowrap">Fields</TableHead>
                <TableHead className="w-px whitespace-nowrap">Created</TableHead>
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

function LicenseTypeRow({ licenseType }: { licenseType: LicenseType; }) {
  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/records/license-types/${licenseType.slug}`}
          className="min-w-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="font-medium text-foreground hover:underline">{licenseType.name}</span>
          {licenseType.description ? (
            <span className="block truncate text-xs text-muted-foreground">{licenseType.description}</span>
          ) : null}
        </Link>
      </TableCell>
      <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">
        {licenseType.fieldCount ?? 0}
      </TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground">
        {formatDate(licenseType.createdAt)}
      </TableCell>
    </TableRow>
  );
}
