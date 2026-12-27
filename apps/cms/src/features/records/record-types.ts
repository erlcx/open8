import type { FirstClassRecordType } from "@open8/types";

export interface RecordTypeMeta {
  type: FirstClassRecordType;
  label: string;
}

/** The forms people fill in, in the order they show up in the CAD. */
export const RECORD_TYPES: RecordTypeMeta[] = [
  { type: "character", label: "Character" },
  { type: "vehicle", label: "Vehicle" },
  { type: "citation", label: "Citation" },
  { type: "warrant", label: "Warrant" },
  { type: "arrest", label: "Arrest" }
];

export const RECORD_TYPE_BY_KEY = Object.fromEntries(
  RECORD_TYPES.map((meta) => [meta.type, meta])
) as Record<FirstClassRecordType, RecordTypeMeta>;

export function isFirstClassRecordType(value: string | undefined): value is FirstClassRecordType {
  return value !== undefined && value in RECORD_TYPE_BY_KEY;
}
