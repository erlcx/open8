/**
 * `certifications`, `infractions`, and `applicationHistory` are JSON columns on a
 * membership, so the API hands them back as untyped records. These readers pull
 * out the fields the platform actually writes and drop anything malformed rather
 * than rendering `[object Object]` — a row that can't be read is a row we don't show.
 */

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

export interface MemberCertification {
  name: string;
  issuedAt: string | null;
  issuedBy: string | null;
}

export function readCertifications(rows: Record<string, unknown>[] = []): MemberCertification[] {
  return rows.flatMap((row) => {
    const name = str(row.name);
    return name ? [{ name, issuedAt: str(row.issuedAt), issuedBy: str(row.issuedBy) }] : [];
  });
}

export interface MemberInfraction {
  type: string;
  reason: string | null;
  at: string | null;
}

export function readInfractions(rows: Record<string, unknown>[] = []): MemberInfraction[] {
  return rows.flatMap((row) => {
    const type = str(row.type);
    return type ? [{ type, reason: str(row.reason), at: str(row.at) }] : [];
  });
}

export interface MemberApplicationRecord {
  formId: string;
  formTitle: string;
  responseId: string;
  decision: string;
  decidedAt: string | null;
}

export function readApplicationHistory(rows: Record<string, unknown>[] = []): MemberApplicationRecord[] {
  return rows.flatMap((row) => {
    const formId = str(row.formId);
    const responseId = str(row.responseId);
    if (!formId || !responseId) return [];
    return [
      {
        formId,
        responseId,
        formTitle: str(row.formTitle) ?? "Application",
        decision: str(row.decision) ?? "decided",
        decidedAt: str(row.decidedAt)
      }
    ];
  });
}

/** Title-cases the raw `type`/`decision` strings the API stores. */
export function humanize(value: string): string {
  const words = value.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
