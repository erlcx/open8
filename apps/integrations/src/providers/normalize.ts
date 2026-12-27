// Defensive coercion helpers for normalizing untyped provider JSON into the
// shared live model. Providers return loosely-typed payloads; we never trust the
// shape and coerce every field.

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function asNumber(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** ER:LC identifies players/callers as "Name:Id"; split on the last colon. */
export function splitNameId(value: unknown): { name: string; id: string } {
  const str = asString(value);
  const idx = str.lastIndexOf(":");
  if (idx === -1) {
    return { name: str, id: "" };
  }
  return { name: str.slice(0, idx), id: str.slice(idx + 1) };
}

/** The game numbers its 911 calls from 1 again each session, so the start time is part of the id. */
export function callExternalId(callNumber: number, startedAt: unknown): string {
  return startedAt ? `${callNumber}-${asNumber(startedAt)}` : String(callNumber);
}
