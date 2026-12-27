import type { ReactNode } from "react";
import { Badge } from "@open8/ui";
import type { MemberStatus } from "@open8/types";

import type { FieldDefinition, LeoRecordType } from "../../lib/api";
import { TextLink } from "../../components/section";

/** Shared records presentation: names for stored statuses, and the danger signals. */

const RECORD_TYPE_LABELS: Record<LeoRecordType, string> = {
  citation: "Citation",
  warrant: "Warrant",
  arrest: "Arrest record"
};

export function recordTypeLabel(type: LeoRecordType): string {
  return RECORD_TYPE_LABELS[type];
}

const RECORD_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  issued: "Issued",
  paid: "Paid",
  served: "Served",
  expired: "Expired",
  voided: "Voided"
};

export function recordStatusLabel(status: string): string {
  return RECORD_STATUS_LABELS[status] ?? humanize(status);
}

/** The word to look twice at: a BOLO, a warrant, a stolen car. Red in every community. */
export function DangerBadge({ children }: { children: ReactNode }) {
  return (
    <Badge className="shrink-0 bg-destructive-solid font-bold text-destructive-foreground">
      {children}
    </Badge>
  );
}

/** Something an officer must read before acting on this record. */
export function DangerNotice({
  title,
  onOpen,
  children
}: {
  title: string;
  onOpen?: () => void;
  children?: ReactNode;
}) {
  return (
    <section role="alert" className="rounded-lg bg-destructive-solid/40 px-4 py-3 text-sm">
      <h3 className="text-base font-bold leading-6">
        {onOpen ? (
          <TextLink onClick={onOpen} className="font-bold decoration-foreground/60">
            {title}
          </TextLink>
        ) : (
          title
        )}
      </h3>
      {children}
    </section>
  );
}

/** Only a warrant that can still be acted on stands out; the rest is a plain word. */
export function RecordStatus({ type, status }: { type: LeoRecordType; status: string | null }) {
  if (!status) return null;
  if (type === "warrant" && status === "active") return <DangerBadge>Active</DangerBadge>;
  return <span className="shrink-0 text-muted-foreground">{recordStatusLabel(status)}</span>;
}

/** What a record is for, in one line: its first written-in field, usually the charge. */
export function recordSummary(
  fields: FieldDefinition[],
  values: Record<string, unknown>
): string | null {
  for (const field of fields) {
    const value = values[field.key];
    if (field.type === "text" && typeof value === "string" && value) return value;
  }
  return null;
}

const LICENSE_STATUS_LABELS: Record<string, string> = {
  active: "Valid",
  suspended: "Suspended",
  revoked: "Revoked",
  expired: "Expired"
};

export function LicenseStatus({ status }: { status: string }) {
  const label = LICENSE_STATUS_LABELS[status] ?? humanize(status);
  if (status === "active") return <span className="text-muted-foreground">{label}</span>;
  return <Badge variant="warning">{label}</Badge>;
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

/** Fallback for a status the server adds before the map catches up. */
function humanize(value: string): string {
  const words = value.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
