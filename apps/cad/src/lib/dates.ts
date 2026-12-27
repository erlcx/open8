/** "14 Dec", with the year once it isn't this one. */
const day = (date: Date) =>
  date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" })
  });

/** A date as people write it. "2026-12-14" is that day wherever it is read. */
export function formatDate(value: string): string {
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00` : value);
  return Number.isNaN(date.getTime()) ? value : day(date);
}

/** "14:05" */
export function formatTime(value: string): string {
  return new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** "14:05" today, "14 Dec, 14:05" on any other day. */
export function formatDateTime(value: string): string {
  const date = new Date(value);
  const today = date.toDateString() === new Date().toDateString();
  return today ? formatTime(value) : `${day(date)}, ${formatTime(value)}`;
}

/** A moment as a `datetime-local` input wants it: local time, to the minute. */
export function toDateTimeInput(value: string | Date): string {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
