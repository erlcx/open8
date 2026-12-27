import type { AuditActionType, AuditArea } from "@open8/types";
import { permissionDefinitions } from "@open8/permissions";

import type { AuditLogEntry } from "../../lib/api";
import { formatDate } from "../../lib/format";

export const auditAreaLabel: Record<Exclude<AuditArea, "auth">, string> = {
  community: "Community",
  member: "Members",
  department: "Departments",
  rank: "Ranks",
  cad: "CAD",
  discord: "Discord",
  integration: "Game server",
  record_schema: "Record fields",
  dataset: "Datasets",
  record: "Records",
  application: "Applications",
  document: "Documents",
  announcement: "Announcements",
  media: "Images",
  radio: "Radio"
};

/** Things people do to their own account aren't in the community's log. */
type LoggedAction = Exclude<
  AuditActionType,
  `auth.${string}` | "discord.account_linked" | "discord.account_unlinked"
>;

/**
 * What someone did, written to follow their name. `{…}` is filled in from the entry; `{name}` is
 * the thing it happened to.
 */
const SENTENCES: Record<LoggedAction, string> = {
  "community.created": "set up the community",
  "community.updated": "changed the community settings",
  "community.ownership_transferred": "handed over the community",
  "community.archived": "archived the community",
  "member.invited": "invited {name}",
  "member.invite_cancelled": "cancelled the invitation for {name}",
  "member.joined": "joined",
  "member.approved": "approved {name}",
  "member.suspended": "suspended {name}",
  "member.removed": "removed {name}",
  "member.banned": "banned {name}",
  "member.restored": "restored {name}",
  "member.notes_updated": "changed the staff notes on {name}",
  "join_link.created": "made a join link",
  "join_link.revoked": "turned off a join link",
  "department.created": "created {name}",
  "department.updated": "changed {name}",
  "department.archived": "archived {name}",
  "rank.created": "created the rank {name}",
  "rank.updated": "changed the rank {name}",
  "rank.reordered": "reordered the ranks",
  "cad.settings_changed": "changed the CAD settings",
  "discord.connected": "connected {name}",
  "discord.disconnected": "disconnected {name}",
  "discord.mapping_changed": "changed which Discord roles people get",
  "discord.resynced": "synced Discord roles",
  "integration.connected": "connected {name}",
  "integration.disconnected": "disconnected {name}",
  "integration.key_rotated": "changed the server key",
  "integration.command_ran": "ran {command} in the game",
  "record_schema.field_created": "added the field {name} to {schema}",
  "record_schema.field_updated": "changed the field {name} on {schema}",
  "record_schema.field_deleted": "deleted the field {name} from {schema}",
  "record_schema.fields_reordered": "reordered the fields of {schema}",
  "dataset.created": "created the dataset {name}",
  "dataset.updated": "changed the dataset {name}",
  "dataset.deleted": "deleted the dataset {name}",
  "dataset.entry_created": "added an entry to {name}",
  "dataset.entry_updated": "changed an entry in {name}",
  "dataset.entry_deleted": "deleted an entry from {name}",
  "character.created": "created the character {name}",
  "character.updated": "changed the character {name}",
  "character.archived": "deleted the character {name}",
  "vehicle.created": "registered the vehicle {name}",
  "vehicle.updated": "changed the vehicle {name}",
  "vehicle.archived": "deleted the vehicle {name}",
  "vehicle.flagged": "flagged {vehicle}",
  "vehicle.flag_cleared": "cleared a flag on {vehicle}",
  "vehicle.note_added": "added a note to {vehicle}",
  "vehicle.note_removed": "removed a note from {vehicle}",
  "unit.on_duty": "went on duty as {name}",
  "unit.status_changed": "set {name} to {status}",
  "unit.off_duty": "took {name} off duty",
  "call.created": "opened {name}",
  "call.updated": "changed {name}",
  "call.status_changed": "set {name} to {status}",
  "call.unit_assigned": "sent {unit} to {name}",
  "call.unit_cleared": "cleared {unit} from {name}",
  "call.note_added": "added a note to {name}",
  "call.closed": "closed {name}",
  "call.cancelled": "cancelled {name}",
  "bolo.created": "put out the BOLO {name}",
  "bolo.updated": "changed the BOLO {name}",
  "bolo.deactivated": "cleared the BOLO {name}",
  "incident.created": "started {name}",
  "incident.updated": "changed {name}",
  "incident.filed": "filed {name}",
  "incident.archived": "archived {name}",
  "incident.patient_note_added": "added a patient note to {name}",
  "incident.patient_note_removed": "removed a patient note from {name}",
  "incident.rescue_logged": "logged a rescue on {name}",
  "incident.rescue_removed": "removed a rescue from {name}",
  "license_type.created": "created the license type {name}",
  "license_type.updated": "changed the license type {name}",
  "license_type.archived": "deleted the license type {name}",
  "license.issued": "gave {name} a license: {license}",
  "license.updated": "changed a license of {name}",
  "license.revoked": "revoked a license of {name}",
  "record.created": "added {record} to {name}",
  "record.updated": "changed {record} of {name}",
  "application.form_created": "created the form {name}",
  "application.form_updated": "changed the form {name}",
  "application.form_archived": "archived the form {name}",
  "application.submitted": "sent an application",
  "application.status_changed": "set the application of {name} to {status}",
  "application.note_added": "added a note to the application of {name}",
  "application.accepted": "accepted the application of {name}",
  "application.denied": "denied the application of {name}",
  "application.withdrawn": "withdrew an application",
  "document.created": "created the document {name}",
  "document.updated": "changed the document {name}",
  "document.archived": "deleted the document {name}",
  "announcement.created": "created the announcement {name}",
  "announcement.updated": "changed the announcement {name}",
  "announcement.archived": "deleted the announcement {name}",
  "template.applied": "used the template {name}",
  "media.image_registered": "added {name}",
  "media.image_updated": "changed {name}",
  "media.image_archived": "deleted {name}",
  "radio.channel_created": "created the channel {name}",
  "radio.channel_updated": "changed the channel {name}",
  "radio.channel_deleted": "deleted the channel {name}",
  "radio.channel_moved": "moved the channel {name}",
  "radio.channel_locked": "locked the channel {name}",
  "radio.channel_unlocked": "unlocked the channel {name}",
  "radio.access_changed": "changed who can use the channel {name}",
  "radio.member_moved": "moved {person} to {name}",
  "radio.member_muted": "muted {person} on the radio",
  "radio.member_disconnected": "disconnected {person} from {name}"
};

/** One action can cover a few different things; the entry says which. */
const CHANGES: Record<string, string> = {
  "department.updated/member_assigned": "added {person} to {name}",
  "department.updated/member_removed": "removed {person} from {name}",
  "department.updated/member_callsign_set": "gave {person} the callsign {callsign} in {name}",
  "rank.updated/member_promoted": "gave {person} the rank {name}",
  "rank.updated/member_demoted": "took the rank {name} from {person}",
  "rank.updated/archived": "deleted the rank {name}",
  "application.form_updated/question_schema": "changed the questions of {name}",
  "radio.channel_updated/category_created": "created the channel group {name}",
  "radio.channel_updated/category_updated": "changed the channel group {name}",
  "radio.channel_updated/category_deleted": "deleted the channel group {name}"
};

const NOUNS: Record<string, string> = {
  community_membership: "a member",
  membership: "a member",
  radio_member: "a member",
  cad_unit: "a unit",
  cad_call: "a call",
  cad_bolo: "a BOLO",
  cad_incident_report: "an incident report",
  cad_settings: "the CAD settings",
  community: "the community",
  community_image: "an image",
  discord_connection: "a Discord server",
  discord_mapping: "a Discord role",
  game_connection: "the game server",
  record_field_definition: "a field",
  application_response: "an application",
  application_form: "an application form",
  announcement: "an announcement",
  arrest: "an arrest",
  radio_category: "a channel group",
  radio_channel: "a channel",
  license_type: "a license type",
  vehicle_flag: "a vehicle flag",
  vehicle_note: "a vehicle note"
};

function nounOf(objectType: string): string {
  return NOUNS[objectType] ?? `a ${objectType.replace(/_/g, " ")}`;
}

/** "an application form" in a list of kinds: "Application forms". */
export function objectTypeLabel(objectType: string): string {
  return capitalize(nounOf(objectType).replace(/^(an?|the) /, ""));
}

export type SentencePart = { text: string; name: boolean };
type Names = Record<string, string>;
type Values = Record<string, unknown>;

/** What happened, in parts so the names can stand out. */
export function describeEntry(entry: AuditLogEntry, names: Names): SentencePart[] {
  return sentenceFor(entry)
    .split(/(\{\w+\})/)
    .filter(Boolean)
    .map((part) => {
      const key = /^\{(\w+)\}$/.exec(part)?.[1];
      return key ? fill(key, entry, names) : { text: part, name: false };
    });
}

function sentenceFor({ action, metadata }: AuditLogEntry): string {
  if (action === "radio.member_muted" && metadata.muted === false) return "unmuted {person} on the radio";
  if (action === "department.updated" && metadata.change === "member_callsign_set" && !metadata.callsign) {
    return "took the callsign of {person} in {name}";
  }
  return (
    CHANGES[`${action}/${metadata.change}`] ?? SENTENCES[action as LoggedAction] ?? action.replace(/[._]/g, " ")
  );
}

function fill(key: string, entry: AuditLogEntry, names: Names): SentencePart {
  const { metadata, objectId, objectType } = entry;
  const next = asValues(metadata.next);
  const named = (id: unknown, fallback: string): SentencePart =>
    typeof id === "string" && names[id]
      ? { text: names[id], name: true }
      : { text: fallback, name: false };

  switch (key) {
    case "name":
      return thingName(entry, names);
    case "person":
      return named(metadata.membershipId, "a member");
    case "unit":
      return named(metadata.unitId, "a unit");
    case "vehicle":
      return named(metadata.vehicleId, "a vehicle");
    case "license":
      return named(metadata.licenseTypeId, "license");
    case "schema": {
      const id = metadata.datasetId ?? metadata.licenseTypeId;
      return named(id, `${String(metadata.recordType ?? "record").replace(/_/g, " ")}s`);
    }
    case "record":
      return { text: nounOf(String(metadata.recordType ?? objectType)), name: false };
    case "status":
      return { text: humanize(metadata.to ?? next?.status ?? "another status").toLowerCase(), name: true };
    case "callsign":
    case "command":
      return { text: String(metadata[key] ?? objectId ?? ""), name: true };
    default:
      return { text: "", name: false };
  }
}

/** What the thing is called now, or was called when this happened. */
function thingName({ objectId, objectType, metadata }: AuditLogEntry, names: Names): SentencePart {
  const container = objectType === "dataset_entry" ? metadata.datasetId : objectId;
  if (typeof container === "string" && names[container]) return { text: names[container], name: true };

  const nested = Object.entries(metadata)
    .filter(([key]) => key !== "previous" && key !== "settings")
    .map(([, value]) => asValues(value));
  for (const values of [metadata, ...nested, asValues(metadata.previous)]) {
    const name = values?.name ?? values?.title ?? values?.displayName ?? values?.label ?? values?.plate ?? values?.guildName;
    if (typeof name === "string" && name) return { text: name, name: true };
  }
  return { text: nounOf(objectType), name: false };
}

/** Whose name the sentence starts with: people join by themselves, whoever let them in. */
export function whoDidIt(entry: AuditLogEntry, names: Names): { name: string; imageUrl: string | null } {
  if (entry.action === "member.joined") {
    const { text, name } = thingName(entry, names);
    if (name && text !== entry.actor?.displayName) return { name: text, imageUrl: null };
  }
  return entry.actor
    ? { name: entry.actor.displayName, imageUrl: entry.actor.imageUrl }
    : { name: "Open8", imageUrl: null };
}

const FILTER_NOUNS: Record<string, string> = {
  member: "a member",
  department: "a department",
  unit: "a unit",
  call: "a call",
  incident: "an incident report",
  dataset: "a dataset",
  discord: "a Discord server",
  integration: "the game server",
  media: "an image",
  license: "a character",
  record: "a character",
  application: "a member"
};

function actionLabel(action: LoggedAction): string {
  const area = action.split(".")[0];
  return SENTENCES[action]
    .replace(/ to \{status\}/, " to another status")
    .replace(/\bthe (rank|field|character|vehicle|dataset|license type|form|document|template|BOLO|channel|announcement) \{name\}/, (_, noun: string) =>
      `${noun === "announcement" ? "an" : "a"} ${noun}`
    )
    .replace(/ (to|on|from|of) \{schema\}/, "")
    .replace(": {license}", "")
    .replace("{record}", "a record")
    .replace("{command}", "a command")
    .replace("{person}", "a member")
    .replace("{unit}", "a unit")
    .replace("{vehicle}", "a vehicle")
    .replace("{name}", action === "radio.member_moved" || action === "radio.member_disconnected" ? "a channel" : FILTER_NOUNS[area] ?? "");
}

/** The actions to filter by: "Suspended a member". */
export const actionOptions = (Object.keys(SENTENCES) as LoggedAction[])
  .map((action) => ({ value: action, label: capitalize(actionLabel(action)) }));

export interface FieldChange {
  label: string;
  before: string;
  after: string;
}

/** Fields that say nothing to a person. */
const INTERNAL = /^(id|.*Id|.*Ids|slug|key|createdAt|updatedAt|position|cdnKey)$/;

/** What an edit changed, where the values can be read. */
export function changesIn({ metadata }: AuditLogEntry): FieldChange[] {
  if ("previousNotes" in metadata || "nextNotes" in metadata) {
    return [{ label: "Notes", before: readable(metadata.previousNotes) ?? "", after: readable(metadata.nextNotes) ?? "" }];
  }
  const previous = asValues(metadata.previous);
  const next = asValues(metadata.next);
  if (!previous || !next) return [];

  const changes: FieldChange[] = [];
  // Records and characters keep their custom fields one level down.
  const compare = (before: Values, after: Values) => {
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (INTERNAL.test(key) || JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
      if (key === "values") {
        compare(asValues(before[key]) ?? {}, asValues(after[key]) ?? {});
        continue;
      }
      const values = [readable(before[key]), readable(after[key])];
      changes.push({
        label: humanize(key),
        before: values[0] ?? "Can't be shown here",
        after: values[1] ?? "Can't be shown here"
      });
    }
  };
  compare(previous, next);
  return changes;
}

function readable(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return "Empty";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}(T|$)/.test(value)) return formatDate(value);
    return /^[a-z]+(_[a-z]+)+$/.test(value) ? humanize(value) : value;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "None";
    if (!value.every((item) => typeof item === "string")) return null;
    return value.map((item) => PERMISSION_LABELS.get(item) ?? humanize(item)).join(", ");
  }
  return null;
}

const PERMISSION_LABELS = new Map<string, string>(permissionDefinitions.map(({ key, label }) => [key, label]));

/** `shortName` and `at_hospital` as words. */
function humanize(value: unknown): string {
  return capitalize(
    String(value)
      .replace(/_/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .replace(/\burl\b/, "")
      .trim()
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const asValues = (value: unknown): Values | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Values) : undefined;
