import {
  cadModuleCatalog,
  communityAccessModeLabels,
  type AuditActionType,
  type AuditArea,
  type CommunityAccessMode
} from "@open8/types";
import { permissionDefinitions } from "@open8/permissions";

import type { AuditLogEntry, AuditName } from "../../lib/api";
import { weekdays } from "../../lib/days";
import { formatDate, formatDays, formatMinutes } from "../../lib/format";

export const auditAreaLabel: Record<Exclude<AuditArea, "auth">, string> = {
  community: "Community",
  member: "Members",
  department: "Departments",
  rank: "Ranks",
  cad: "CAD",
  discord: "Discord",
  integration: "Game server",
  record_schema: "Record forms",
  dataset: "Penal code and lists",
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
  "leave.requested": "asked for leave",
  "leave.approved": "approved {name}'s leave",
  "leave.denied": "turned down {name}'s leave",
  "leave.cancelled": "cancelled {name}'s leave",
  "hours.adjusted": "corrected {name}'s duty hours",
  "warning.issued": "gave {name} a warning",
  "warning.withdrawn": "withdrew a warning from {name}",
  "warning.appealed": "appealed a warning",
  "warning.appeal_accepted": "accepted {name}'s appeal",
  "warning.appeal_denied": "turned down {name}'s appeal",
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
  "dataset.created": "created the list {name}",
  "dataset.updated": "changed the list {name}",
  "dataset.deleted": "deleted the list {name}",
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
  "panic.raised": "pressed panic",
  "panic.acknowledged": "answered {name}'s panic",
  "panic.cleared": "cleared {name}'s panic",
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
  "license_type.created": "created the license {name}",
  "license_type.updated": "changed the license {name}",
  "license_type.archived": "deleted the license {name}",
  "license.issued": "gave {name} the license {license}",
  "license.updated": "changed {name}'s license",
  "license.revoked": "revoked {name}'s license",
  "record.created": "added {record} for {name}",
  "record.updated": "changed {record} of {name}",
  "application.form_created": "created the form {name}",
  "application.form_updated": "changed the form {name}",
  "application.form_archived": "archived the form {name}",
  "application.submitted": "applied to {form}",
  "application.status_changed": "set {name}'s application to {status}",
  "application.note_added": "added a note to {name}'s application",
  "application.accepted": "accepted {name}'s application",
  "application.denied": "denied {name}'s application",
  "application.withdrawn": "withdrew their application to {form}",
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
  "document.updated/published": "published the document {name}",
  "document.updated/draft": "unpublished the document {name}",
  "document.updated/restored": "went back to an earlier version of the document {name}",
  "announcement.updated/published": "published the announcement {name}",
  "announcement.updated/draft": "unpublished the announcement {name}",
  "cad.settings_changed/modules": "turned {features} in the CAD",
  "cad.settings_changed/map": "changed the live map",
  "cad.settings_changed/history": "changed how far back the CAD shows",
  "cad.settings_changed/unitStatuses": "changed the unit statuses",
  "cad.settings_changed/callPriorities": "changed the call priorities",
  "cad.settings_changed/incidentTypes": "changed the incident types",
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
  application_response: "someone",
  pending_member: "someone",
  join_link: "a join link",
  dataset: "a list",
  dataset_entry: "a list",
  application_form: "an application form",
  announcement: "an announcement",
  arrest: "an arrest",
  radio_category: "a channel group",
  radio_channel: "a channel",
  license_type: "a license",
  license: "a character",
  vehicle_flag: "a vehicle flag",
  vehicle_note: "a vehicle note"
};

function nounOf(objectType: string): string {
  return NOUNS[objectType] ?? `a ${objectType.replace(/_/g, " ")}`;
}

export interface SentencePart {
  text: string;
  /** A person or a thing, rather than the words around it. */
  name?: boolean;
  /** The page that shows it. */
  to?: string;
}
export type Names = Record<string, AuditName>;
type Values = Record<string, unknown>;

const PATHS: Record<NonNullable<AuditName["page"]>["type"], string> = {
  member: "/members",
  character: "/characters",
  department: "/departments",
  document: "/documents",
  announcement: "/announcements",
  form: "/applications",
  application: "/applications",
  list: "/settings/lists",
  license: "/settings/licenses"
};

function pathTo({ page }: AuditName): string | undefined {
  if (!page) return undefined;
  const { type, id, formId } = page;
  return type === "application" ? `${PATHS.application}/${formId}/responses/${id}` : `${PATHS[type]}/${id}`;
}

/** Something by its id, with a link when it still has a page. */
export function named(id: unknown, names: Names): SentencePart | null {
  const found = typeof id === "string" ? names[id] : undefined;
  return found ? { text: found.name, name: true, to: pathTo(found) } : null;
}

/** What happened, in parts so the names can stand out. */
export function describeEntry(entry: AuditLogEntry, names: Names): SentencePart[] {
  return sentenceFor(entry)
    .split(/(\{\w+\})/)
    .filter(Boolean)
    .map((part) => {
      const key = /^\{(\w+)\}$/.exec(part)?.[1];
      return key ? fill(key, entry, names) : { text: part };
    });
}

function sentenceFor(entry: AuditLogEntry): string {
  const { action, actor, metadata, objectId } = entry;
  if (action.startsWith("leave.") && actor?.membershipId && actor.membershipId === objectId) {
    return SENTENCES[action as LoggedAction].replace("{name}'s", "their own");
  }
  if (action === "radio.member_muted" && metadata.muted === false) return "unmuted {person} on the radio";
  if (action === "department.updated" && metadata.change === "member_callsign_set" && !metadata.callsign) {
    return "took {person}'s callsign in {name}";
  }
  return (
    CHANGES[`${action}/${changeOf(entry)}`] ?? SENTENCES[action as LoggedAction] ?? action.replace(/[._]/g, " ")
  );
}

/** Which of the things an action covers this was. */
function changeOf({ action, metadata }: AuditLogEntry): unknown {
  if (action === "cad.settings_changed") {
    const parts = Object.keys(metadata);
    return parts.length === 1 ? parts[0] : undefined;
  }
  if (metadata.restoredFromVersion) return "restored";
  const status = asValues(metadata.next)?.status;
  if (status && status !== asValues(metadata.previous)?.status) return status;
  return metadata.change;
}

function fill(key: string, entry: AuditLogEntry, names: Names): SentencePart {
  const { metadata, objectId, objectType } = entry;
  const next = asValues(metadata.next);

  switch (key) {
    case "name":
      return thingName(entry, names);
    case "person":
      return named(metadata.membershipId, names) ?? { text: "a member" };
    case "unit":
      return named(metadata.unitId, names) ?? { text: "a unit" };
    case "vehicle":
      return named(metadata.vehicleId, names) ?? { text: "a vehicle" };
    case "license":
      return named(metadata.licenseTypeId, names) ?? { text: "they applied for" };
    case "form":
      return (
        named(metadata.formId ?? (objectId ? names[objectId]?.page?.formId : null), names) ?? {
          text: "the community"
        }
      );
    case "schema": {
      const { recordType } = metadata;
      if (typeof recordType === "string") {
        return { text: `the ${recordType} form`, name: true, to: `/settings/record-forms/${recordType}` };
      }
      return named(metadata.datasetId ?? metadata.licenseTypeId, names) ?? { text: "a list" };
    }
    case "features": {
      const switched = Object.entries(asValues(metadata.modules) ?? {});
      const [on, off] = [true, false].map((state) =>
        switched.filter(([, value]) => value === state).map(([module]) => featureName(module))
      );
      const say = (state: string, features: string[]) =>
        features.length > 0 ? `${state} ${new Intl.ListFormat("en-US").format(features)}` : "";
      return { text: [say("on", on), say("off", off)].filter(Boolean).join(" and turned "), name: true };
    }
    case "record":
      return { text: nounOf(String(metadata.recordType ?? objectType)) };
    case "status":
      return { text: humanize(metadata.to ?? next?.status ?? "another status").toLowerCase(), name: true };
    case "callsign":
    case "command":
      return { text: String(metadata[key] ?? ""), name: true };
    default:
      return { text: "" };
  }
}

const featureName = (module: string) =>
  cadModuleCatalog.find(({ key }) => key === module)?.label ?? humanize(module);

/** What the thing is called now, or was called when this happened. */
function thingName({ objectId, objectType, metadata }: AuditLogEntry, names: Names): SentencePart {
  const known = named(objectType === "dataset_entry" ? metadata.datasetId : objectId, names);
  if (known) return known;

  const nested = Object.entries(metadata)
    .filter(([key]) => key !== "previous" && key !== "settings")
    .map(([, value]) => asValues(value));
  for (const values of [metadata, ...nested, asValues(metadata.previous)]) {
    const name = values?.name ?? values?.title ?? values?.displayName ?? values?.label ?? values?.plate ?? values?.guildName;
    if (typeof name === "string" && name) return { text: name, name: true };
  }
  return { text: nounOf(objectType) };
}

/** Whose name the sentence starts with: people join by themselves, whoever let them in. */
export function whoDidIt(
  { action, actor, objectId }: AuditLogEntry,
  names: Names
): SentencePart & { imageUrl: string | null } {
  if (action === "member.joined") {
    const member = named(objectId, names);
    if (member) return { ...member, imageUrl: objectId === actor?.membershipId ? actor.imageUrl : null };
  }
  if (!actor) return { text: "Open8", imageUrl: null };
  return {
    text: actor.displayName,
    name: true,
    to: actor.membershipId ? `/members/${actor.membershipId}` : undefined,
    imageUrl: actor.imageUrl
  };
}

const FILTER_NOUNS: Record<string, string> = {
  member: "a member",
  department: "a department",
  unit: "a unit",
  call: "a call",
  incident: "an incident report",
  dataset: "a list",
  discord: "a Discord server",
  integration: "the game server",
  media: "an image",
  license: "a character",
  record: "a character",
  application: "someone"
};

function actionLabel(action: LoggedAction): string {
  const area = action.split(".")[0];
  return SENTENCES[action]
    .replace(/ to \{status\}/, " to another status")
    .replace(/\bthe (rank|field|character|vehicle|list|license|form|document|template|BOLO|channel|announcement) \{name\}/, (_, noun: string) =>
      `${noun === "announcement" ? "an" : "a"} ${noun}`
    )
    .replace(/ (to|on|from|of) \{schema\}/, "")
    .replace("the license {license}", "a license")
    .replace("{form}", "a form")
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

/** The actions someone may mean by a search, like "banned". */
export function actionsMatching(search: string): AuditActionType[] {
  const needle = search.trim().toLowerCase();
  if (needle.length < 3) return [];
  return actionOptions.filter(({ label }) => label.toLowerCase().includes(needle)).map(({ value }) => value);
}

export interface FieldChange {
  label: string;
  /** Missing when only the new value was kept. */
  before?: string | null;
  after: string;
}

/** Fields that say nothing to a person. */
const INTERNAL = /^(id|.*Id|.*Ids|slug|key|createdAt|updatedAt|publishedAt|position|cdnKey|currentVersion)$/;

/** Long texts are cut: this shows what kind of change it was, and the page has the rest. */
const MAX_LENGTH = 300;

/** What an edit changed, where the values can be read. */
export function changesIn({ action, metadata }: AuditLogEntry): FieldChange[] {
  if (action === "cad.settings_changed") return cadChanges(metadata);
  if ("previousNotes" in metadata || "nextNotes" in metadata) {
    return [
      { label: "Notes", before: readable("notes", metadata.previousNotes), after: readable("notes", metadata.nextNotes) ?? "" }
    ];
  }
  if (action === "hours.adjusted") {
    const minutes = Number(metadata.minutes);
    const amount = `${formatMinutes(Math.abs(minutes))} ${minutes < 0 ? "taken off" : "added"}`;
    return [{ label: formatDate(String(metadata.day)), after: amount }];
  }
  if (action.startsWith("leave.")) {
    const days = formatDays(String(metadata.startsOn), String(metadata.endsOn));
    return [{ label: "Days", after: metadata.ended ? `${days}, ended early` : days }];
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
      const [was, is] = [readable(key, before[key]), readable(key, after[key])];
      if (was !== null && is !== null && was !== is) changes.push({ label: labelOf(key), before: was, after: is });
    }
  };
  compare(previous, next);
  return changes;
}

const CAD_PARTS: Record<string, string> = {
  unitStatuses: "Unit statuses",
  callPriorities: "Call priorities",
  incidentTypes: "Incident types"
};

function cadChanges(metadata: Values): FieldChange[] {
  const { modules, fireEms, history, map } = metadata;
  const changes: FieldChange[] = Object.entries(asValues(modules) ?? {}).map(([module, on]) => ({
    label: featureName(module),
    after: on ? "On" : "Off"
  }));
  const notes = asValues(fireEms)?.patientCareNotes;
  if (notes !== undefined) changes.push({ label: "Patient care notes", after: notes ? "On" : "Off" });
  for (const [key, label] of Object.entries(CAD_PARTS)) {
    const options = metadata[key];
    if (Array.isArray(options)) changes.push({ label, after: options.map((option) => option.label).join(", ") });
  }
  if (map) changes.push({ label: "Live map", after: asValues(map)?.source === "custom" ? "Own picture" : "ER:LC map" });
  const days = asValues(history)?.retentionDays;
  if (days !== undefined) changes.push({ label: "Days to show", after: days === null ? "Everything" : String(days) });
  return changes;
}

/** Fields whose key isn't what the page calls them. */
const FIELD_LABELS: Record<string, string> = {
  accessMode: "How people get in",
  radioEnabled: "Radio",
  weekStartsOn: "First day of the week",
  weeklyMinutes: "Hours a week",
  body: "Text"
};

const labelOf = (key: string) => FIELD_LABELS[key] ?? humanize(key.replace(/Url$/, ""));

/** A stored value as a person would say it, or null when there's no good way to. */
function readable(key: string, value: unknown): string | null {
  if (value === null || value === undefined || value === "") return "Empty";
  if (/Url$/.test(key)) return "A picture";
  if (key === "weekStartsOn") return weekdays[Number(value)] ?? null;
  if (key === "weeklyMinutes") return formatMinutes(Number(value));
  if (key === "accessMode") return communityAccessModeLabels[value as CommunityAccessMode] ?? String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}(T|$)/.test(value)) return formatDate(value);
    if (/^(status|visibility|kind|type)$/.test(key) || /^[a-z]+(_[a-z]+)+$/.test(value)) return humanize(value);
    return value.length > MAX_LENGTH ? `${value.slice(0, MAX_LENGTH).trimEnd()}…` : value;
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
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const asValues = (value: unknown): Values | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Values) : undefined;
