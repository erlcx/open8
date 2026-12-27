import type { AuditArea } from "@openten8/types";

/** Short, nicely-cased labels for each audit area (drives the area filter + badges). */
export const auditAreaLabel: Record<AuditArea, string> = {
  auth: "Auth",
  community: "Community",
  member: "Members",
  department: "Departments",
  rank: "Ranks",
  cad: "CAD",
  discord: "Discord",
  integration: "Game integration",
  record_schema: "Record schemas",
  dataset: "Datasets",
  record: "Records",
  application: "Applications",
  document: "Documents",
  announcement: "Announcements",
  media: "Media library",
  radio: "Radio"
};

/**
 * Turn an action key like `record_schema.field_created` into a readable
 * sentence ("Record schema field created"). Acronyms we care about are fixed up.
 */
export function humanizeAction(action: string): string {
  const text = action.replace(/[._]/g, " ");
  const sentence = text.charAt(0).toUpperCase() + text.slice(1);
  return sentence.replace(/\bcad\b/gi, "CAD");
}

/** Turn an object type like `application_form` into "Application form". */
export function humanizeObjectType(value: string): string {
  const text = value.replace(/[._]/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
