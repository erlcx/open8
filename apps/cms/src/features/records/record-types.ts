import type { FirstClassRecordType } from "@openten8/types";

export interface RecordTypeMeta {
  type: FirstClassRecordType;
  label: string;
  description: string;
}

/** The five first-class record types owners configure custom fields for. */
export const RECORD_TYPES: RecordTypeMeta[] = [
  {
    type: "character",
    label: "Character",
    description: "The in-character person a member registers and plays."
  },
  {
    type: "vehicle",
    label: "Vehicle",
    description: "A vehicle owned by a character."
  },
  {
    type: "citation",
    label: "Citation",
    description: "A citation issued against a character."
  },
  {
    type: "warrant",
    label: "Warrant",
    description: "A warrant against a character."
  },
  {
    type: "arrest",
    label: "Arrest",
    description: "An arrest record against a character."
  }
];

export const RECORD_TYPE_BY_KEY = Object.fromEntries(
  RECORD_TYPES.map((meta) => [meta.type, meta])
) as Record<FirstClassRecordType, RecordTypeMeta>;

export function isFirstClassRecordType(value: string | undefined): value is FirstClassRecordType {
  return value !== undefined && value in RECORD_TYPE_BY_KEY;
}
