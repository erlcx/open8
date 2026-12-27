import { Badge } from "@openten8/ui";
import type { MemberStatus } from "@openten8/types";

import type { LeoRecordType } from "../../lib/api";

/**
 * Shared records presentation helpers. Every other CAD status goes through a
 * label map (`dispatch/shared.tsx`, `fire-ems/shared.tsx`); record, license and
 * membership statuses used to leak raw enum strings ("voided", "suspended") into
 * the UI. These are the maps for them.
 */

type BadgeVariant = "neutral" | "primary" | "success" | "warning" | "destructive" | "info" | "outline";

const RECORD_TYPE_LABELS: Record<LeoRecordType, string> = {
  citation: "Citation",
  warrant: "Warrant",
  arrest: "Arrest record"
};

export function recordTypeLabel(type: LeoRecordType): string {
  return RECORD_TYPE_LABELS[type];
}

/** Warrant + citation lifecycle statuses (they share one badge). */
const RECORD_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  issued: "Issued",
  paid: "Paid",
  served: "Served",
  expired: "Expired",
  voided: "Voided"
};

const RECORD_STATUS_VARIANTS: Record<string, BadgeVariant> = {
  active: "info",
  issued: "info",
  paid: "success",
  served: "success",
  expired: "warning",
  voided: "neutral"
};

export function recordStatusLabel(status: string): string {
  return RECORD_STATUS_LABELS[status] ?? humanize(status);
}

export function RecordStatusBadge({ status }: { status: string | null }) {
  if (!status) return null;
  return <Badge variant={RECORD_STATUS_VARIANTS[status] ?? "neutral"}>{recordStatusLabel(status)}</Badge>;
}

const LICENSE_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  suspended: "Suspended",
  revoked: "Revoked",
  expired: "Expired"
};

const LICENSE_STATUS_VARIANTS: Record<string, BadgeVariant> = {
  active: "success",
  suspended: "warning",
  revoked: "destructive",
  expired: "destructive"
};

export function licenseStatusLabel(status: string): string {
  return LICENSE_STATUS_LABELS[status] ?? humanize(status);
}

export function LicenseStatusBadge({ status }: { status: string }) {
  return <Badge variant={LICENSE_STATUS_VARIANTS[status] ?? "warning"}>{licenseStatusLabel(status)}</Badge>;
}

const MEMBER_STATUS_LABELS: Record<MemberStatus, string> = {
  active: "Active",
  suspended: "Suspended",
  removed: "Removed",
  banned: "Banned"
};

export function memberStatusLabel(status: MemberStatus): string {
  return MEMBER_STATUS_LABELS[status];
}

export function MemberStatusBadge({ status }: { status: MemberStatus }) {
  return <Badge variant={status === "banned" ? "destructive" : "warning"}>{memberStatusLabel(status)}</Badge>;
}

/** Fallback for a status the server adds before the map catches up. */
function humanize(value: string): string {
  const words = value.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
