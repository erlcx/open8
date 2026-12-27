import type { LicenseStatus } from "@openten8/types";

import type { CivilianRecordType } from "../../lib/api";

type BadgeVariant = "success" | "warning" | "info" | "neutral" | "destructive";

export const licenseStatusLabel: Record<LicenseStatus, string> = {
  active: "Active",
  suspended: "Suspended",
  revoked: "Revoked",
  expired: "Expired"
};

export const licenseStatusVariant: Record<LicenseStatus, BadgeVariant> = {
  active: "success",
  suspended: "warning",
  revoked: "destructive",
  expired: "neutral"
};

/** Label + badge variant for a citation/warrant status value (arrests have none). */
const recordStatusMeta: Record<string, { label: string; variant: BadgeVariant }> = {
  issued: { label: "Issued", variant: "info" },
  paid: { label: "Paid", variant: "success" },
  voided: { label: "Voided", variant: "neutral" },
  active: { label: "Active", variant: "warning" },
  served: { label: "Served", variant: "success" },
  expired: { label: "Expired", variant: "neutral" }
};

export function recordStatus(status: string | null): { label: string; variant: BadgeVariant } | null {
  if (!status) return null;
  return recordStatusMeta[status] ?? { label: status, variant: "neutral" };
}

export interface RecordTypeMeta {
  type: CivilianRecordType;
  label: string;
  plural: string;
  /** Whether this record type carries a status lifecycle. */
  hasStatus: boolean;
}

/** The three civilian record types surfaced on a character profile. */
export const CIVILIAN_RECORD_TYPES: RecordTypeMeta[] = [
  { type: "citation", label: "Citation", plural: "Citations", hasStatus: true },
  { type: "warrant", label: "Warrant", plural: "Warrants", hasStatus: true },
  { type: "arrest", label: "Arrest", plural: "Arrests", hasStatus: false }
];
