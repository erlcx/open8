import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@open8/ui";
import type { MemberStatus } from "@open8/types";

import type { Bolo, FieldDefinition, LeoRecordType } from "../../lib/api";
import { FieldValueDisplay, formatMoney } from "./field-value-display";

/** How records read on screen: names for stored statuses, one-line summaries, and danger. */

const RECORD_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  issued: "Unpaid",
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
  to,
  actions,
  children
}: {
  title: ReactNode;
  /** Where to read more about it. */
  to?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded bg-destructive-solid/40 px-4 py-3 text-sm">
      <div className="min-w-0 flex-1 basis-56 break-words">
        <h2 className="font-sans text-[15px] font-bold leading-6">
          {to ? (
            <Link
              to={to}
              className="rounded-sm underline decoration-foreground/50 underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {title}
            </Link>
          ) : (
            title
          )}
        </h2>
        {children}
      </div>
      {actions}
    </section>
  );
}

/** Only a warrant that can still be acted on stands out, and nothing is said of the usual. */
export function RecordStatus({ type, status }: { type: LeoRecordType; status: string | null }) {
  if (!status || (type === "citation" && status === "issued")) return null;
  if (type === "warrant" && status === "active") return <DangerBadge>Active</DangerBadge>;
  return <span className="shrink-0 text-sm text-muted-foreground">{recordStatusLabel(status)}</span>;
}

/** Who or what a BOLO is about. */
export function boloSubject(bolo: Bolo): string {
  return bolo.type === "person"
    ? bolo.subject.characterName ?? "Unknown person"
    : bolo.subject.vehiclePlate ?? "Unknown vehicle";
}

export const isFilled = (value: unknown) =>
  value !== undefined && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0);

/** What a record is for, in one line: its first written-in field, usually the charge. */
export function recordSummary(
  fields: FieldDefinition[],
  values: Record<string, unknown>
): string | null {
  const field = fields.find(({ type, key }) => type === "text" && isFilled(values[key]));
  return field ? String(values[field.key]) : null;
}

/** {@link recordSummary}, or the entry picked from a list when nothing is written in. */
export function RecordSummary({ fields, values }: { fields: FieldDefinition[]; values: Record<string, unknown> }) {
  const written = recordSummary(fields, values);
  if (written) return written;
  const picked = fields.find(({ type, key }) => type === "lookup" && isFilled(values[key]));
  return picked ? <FieldValueDisplay field={picked} value={values[picked.key]} /> : null;
}

/** The fine or bail that goes with a record. */
export function recordAmount(fields: FieldDefinition[], values: Record<string, unknown>): string | null {
  const field = fields.find(({ type, key }) => type === "money" && Number(values[key]) > 0);
  return field ? formatMoney(field, values[field.key]) : null;
}

/**
 * What to look for on the road: "Red BMW 3 Series, 2016". A community that replaced the
 * usual vehicle fields gets the first ones it wrote instead.
 */
export function vehicleSummary(values: Record<string, unknown>, fields: FieldDefinition[] = []): string {
  const text = (key: string) => (isFilled(values[key]) ? String(values[key]) : null);
  const looks = ["color", "make", "model"].map(text).filter(Boolean).join(" ");
  if (looks) return [looks, text("year")].filter(Boolean).join(", ");
  return fields
    .filter(({ type, key }) => type === "text" && text(key))
    .slice(0, 2)
    .map(({ key }) => text(key))
    .join(", ");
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
  return <span className="font-semibold text-warning">{label}</span>;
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
