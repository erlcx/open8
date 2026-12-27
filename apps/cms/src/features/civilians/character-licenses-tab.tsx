import { Link } from "react-router-dom";
import { Ban, Pencil } from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  Stack,
  StatusIndicator,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast
} from "@open8/ui";

import type { License, LicenseType } from "../../lib/api";
import { useLicenses, useLicenseTypes, useRevokeLicense } from "../../lib/licenses";
import { errorMessage } from "@open8/api-client";
import { formatDate } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { useCommunityContext } from "../communities/community-layout";
import { LicenseFormDialog } from "./license-form-dialog";
import { licenseStatusLabel, licenseStatusTone } from "./record-status";

interface CharacterLicensesTabProps {
  characterId: string;
  /** Issuing, editing, and revoking are staff-only (cms.records.manage). */
  canManage: boolean;
}

export function CharacterLicensesTab({ characterId, canManage }: CharacterLicensesTabProps) {
  const { viewer } = useCommunityContext();
  const query = useLicenses(characterId);
  // Types power the issue flow, which is staff-only; civilians don't fetch them.
  const typesQuery = useLicenseTypes({ enabled: canManage });
  const licenseTypes = typesQuery.data ?? [];

  if (query.isPending) {
    return <LoadingState label="Loading licenses…" />;
  }
  if (query.isError) {
    return <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  const licenses = query.data;
  const noTypes = canManage && typesQuery.data?.length === 0 && licenses.length === 0;

  const issue =
    canManage && licenseTypes.length > 0 ? (
      <LicenseFormDialog characterId={characterId} licenseTypes={licenseTypes} />
    ) : undefined;

  return (
    <Stack gap="md">
      {issue && licenses.length > 0 ? <div className="flex justify-end">{issue}</div> : null}

      {typesQuery.isError ? (
        <p className="text-sm text-destructive">
          Couldn't load the license types, so you can't issue one. {errorMessage(typesQuery.error)}
        </p>
      ) : null}

      {noTypes ? (
        <EmptyState
          title="There are no licenses to issue yet"
          description="Add one, like a driver's license, under License types."
          action={
            viewer.canReadSchemas ? (
              <Button asChild>
                <Link to="/records/license-types">Open license types</Link>
              </Button>
            ) : null
          }
        />
      ) : licenses.length === 0 ? (
        <EmptyState title="No licenses" action={issue} />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>License</TableHead>
                <TableHead className="hidden sm:table-cell">Issued</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead>
                  <span className="sr-only">Status</span>
                </TableHead>
                {canManage ? (
                  <TableHead className="w-px">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {licenses.map((license) => (
                <LicenseRow
                  key={license.id}
                  license={license}
                  characterId={characterId}
                  licenseTypes={licenseTypes}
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

interface LicenseRowProps {
  license: License;
  characterId: string;
  licenseTypes: LicenseType[];
  canManage: boolean;
}

function LicenseRow({ license, characterId, licenseTypes, canManage }: LicenseRowProps) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const revoke = useRevokeLicense(license.id);
  const isRevoked = license.status === "revoked";

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleRevoke() {
    await revoke.mutateAsync(undefined);
    toast({ title: "License revoked", variant: "success" });
  }

  return (
    <TableRow>
      <TableCell className="font-semibold">{license.licenseTypeName}</TableCell>
      <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(license.issuedAt)}</TableCell>
      <TableCell className="text-muted-foreground">
        {license.expiresAt ? formatDate(license.expiresAt) : "Never"}
      </TableCell>
      <TableCell>
        {license.status === "active" ? null : (
          <StatusIndicator
            tone={licenseStatusTone[license.status]}
            label={licenseStatusLabel[license.status]}
            className="font-normal"
          />
        )}
      </TableCell>
      {canManage ? (
        <TableCell>
          <div className="flex items-center justify-end gap-1">
            {isRevoked ? null : (
              <>
                <LicenseFormDialog
                  characterId={characterId}
                  licenseTypes={licenseTypes}
                  license={license}
                  trigger={
                    <IconButton size="sm" variant="ghost" label={`Edit ${license.licenseTypeName}`}>
                      <Pencil />
                    </IconButton>
                  }
                />
                <IconButton
                  size="sm"
                  variant="ghost"
                  label={`Revoke ${license.licenseTypeName}`}
                  onClick={() =>
                    confirm({
                      title: `Revoke ${license.licenseTypeName}?`,
                      description: "This can't be undone, but you can issue a new one.",
                      confirmLabel: "Revoke license",
                      destructive: true,
                      onConfirm: handleRevoke
                    })
                  }
                >
                  <Ban />
                </IconButton>
              </>
            )}
          </div>
          {dialog}
        </TableCell>
      ) : null}
    </TableRow>
  );
}
