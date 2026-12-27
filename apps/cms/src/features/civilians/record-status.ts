import type { StatusTone } from "@open8/ui";
import type { LicenseStatus } from "@open8/types";

import type { CivilianRecordType } from "../../lib/api";

export const licenseStatusLabel: Record<LicenseStatus, string> = {
  active: "Active",
  suspended: "Suspended",
  revoked: "Revoked",
  expired: "Expired"
};

/** A valid license says nothing, so there is no tone for it. */
export const licenseStatusTone: Record<Exclude<LicenseStatus, "active">, StatusTone> = {
  suspended: "away",
  revoked: "error",
  expired: "neutral"
};

interface RecordStatus {
  label: string;
  tone: StatusTone;
}

/** What a citation or warrant can be. Arrests have no status. */
const recordStatuses: Record<string, RecordStatus> = {
  issued: { label: "Issued", tone: "away" },
  paid: { label: "Paid", tone: "online" },
  voided: { label: "Voided", tone: "offline" },
  active: { label: "Active", tone: "error" },
  served: { label: "Served", tone: "online" },
  expired: { label: "Expired", tone: "offline" }
};

export function recordStatus(status: string | null): RecordStatus | null {
  return status ? recordStatuses[status] ?? { label: status, tone: "neutral" } : null;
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
