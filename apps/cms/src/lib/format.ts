/**
 * The CMS speaks two date formats and only two: a day ("12 Mar 2026") for
 * anything you scan in a list, and a day plus a time for anything you audit.
 * Both are locale-resolved, so the month never reads as a number the reader has
 * to decode. Everything renders `em`-dash for a missing value rather than an
 * empty cell, so a blank column always means "we failed to render", not "none".
 */

const dateFormat: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric"
};

const dateTimeFormat: Intl.DateTimeFormatOptions = {
  ...dateFormat,
  hour: "numeric",
  minute: "2-digit"
};

/** "12 Mar 2026". */
export function formatDate(value: string | Date | null | undefined): string {
  const date = toDate(value);
  return date ? date.toLocaleDateString(undefined, dateFormat) : "—";
}

/** "12 Mar 2026, 14:05" — for audit trails, history, and version lists. */
export function formatDateTime(value: string | Date | null | undefined): string {
  const date = toDate(value);
  return date ? date.toLocaleString(undefined, dateTimeFormat) : "—";
}

/** "Mar 2026" — for an "established" line, where the day is noise. */
export function formatMonthYear(value: string | Date | null | undefined): string {
  const date = toDate(value);
  return date ? date.toLocaleDateString(undefined, { year: "numeric", month: "short" }) : "—";
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  // "2008-09-26" alone means midnight UTC, which is still the 25th in America.
  const date =
    value instanceof Date ? value : new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00` : value);
  return Number.isNaN(date.getTime()) ? null : date;
}
