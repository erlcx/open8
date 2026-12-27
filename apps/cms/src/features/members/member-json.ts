/**
 * `applicationHistory` is a JSON column on a membership, so the API hands it back untyped.
 * This reads the fields that are written and leaves out a row that can't be read.
 */

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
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
