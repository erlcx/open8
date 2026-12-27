import { websocketUrl, type TopBarDetail } from "@open8/app-shell";
import { ApiError, type ApiErrorPayload } from "@open8/api-client";
import type { BoloType, CadActivityEntry, CadFireEmsConfig, CadHistoryEntityType, CadIncidentStatus, CadLists, CadMapConfig, CadModule, CallStatus, FieldType, ImageScope, LiveServerState, MemberStatus, PanicAlert, PatientVitals } from "@open8/types";

import { env } from "./env";

export type { LiveServerState, LivePlayer, LiveVehicle, IncomingCall } from "@open8/types";
export type { CadMapConfig, CadMapCalibration, CallStatus, BoloType } from "@open8/types";
export type { CadIncidentStatus, CadHistoryEntityType } from "@open8/types";
export type { PanicAlert, CadActivityEntry, PatientVitals } from "@open8/types";

export { ApiError } from "@open8/api-client";


/** Per-tool capabilities, derived from the member's ranks/permissions. */
export interface CadCapabilities {
  canAccess: boolean;
  canDispatch: boolean;
  canManageUnits: boolean;
  /** Start your own on-view calls and annotate calls you're attached to. */
  canSelfDispatch: boolean;
  canManageCalls: boolean;
  canManageFireEms: boolean;
  canManageCivilians: boolean;
  canManageVehicles: boolean;
  canManageBolos: boolean;
  canManageWarrants: boolean;
  canManageCitations: boolean;
  canManageArrests: boolean;
  canReadRecords: boolean;
  canManageSettings: boolean;
}

export interface CadDepartmentMembership {
  id: string;
  name: string;
  shortName: string | null;
  color: string;
  slug: string;
  /** The department's uploaded icon (CDN URL), or null — shown in pickers. */
  iconUrl: string | null;
  callsign: string | null;
}

/** The signed-in member's CAD access in a community (resolved server-side). */
export interface CadAccess extends CadLists {
  canAccess: boolean;
  membershipId: string;
  membershipStatus: MemberStatus;
  capabilities: CadCapabilities;
  modules: Record<CadModule, boolean>;
  map: CadMapConfig;
  fireEms: CadFireEmsConfig;
  departments: CadDepartmentMembership[];
  /** The one they were last on duty for, if they're still in it. */
  lastDepartmentId: string | null;
  /** Members can type `;ts` and `;panic` in the game's chat. */
  gameCommands: boolean;
}

// --- Civilian + vehicle records (the CAD operational surface) ----------------

export type { FieldType } from "@open8/types";

/** An owner-configured field definition (the same engine the CMS configures). */
export interface FieldDefinition {
  id: string;
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  helpText: string | null;
  config: Record<string, unknown>;
  position: number;
  system: boolean;
}

export interface SelectOption {
  value: string;
  label: string;
}

export interface AutoFillRule {
  from: string;
  to: string;
}

export interface DatasetEntry {
  id: string;
  datasetId: string;
  values: Record<string, unknown>;
}

/** A dataset with its field schema + entries (for rendering a `lookup` field). */
export interface CadDataset {
  id: string;
  name: string;
  kind: string;
  fields: FieldDefinition[];
  entries: DatasetEntry[];
}

/** The owning member of a character — incl. the Roblox id used for live matching. */
export interface OwnerSummary {
  membershipId: string;
  displayName: string;
  robloxUserId: string | null;
  robloxUsername: string | null;
  status: MemberStatus;
}

export interface Character {
  id: string;
  membershipId: string;
  displayName: string;
  idPhotoUrl: string | null;
  values: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/** Enough of a character to pick them in a form. */
export interface CharacterName {
  id: string;
  displayName: string;
  idPhotoUrl: string | null;
  /** The member's name. Missing for people who can't look characters up. */
  playedBy?: string | null;
}

export interface CivilianSummary extends Character {
  owner: OwnerSummary;
  /** A BOLO is out on them or on a vehicle of theirs. */
  hasBolo: boolean;
  hasWarrant: boolean;
}

export interface Vehicle {
  id: string;
  characterId: string;
  plate: string;
  values: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/** A vehicle as listed under its owner. */
export interface CharacterVehicle extends Vehicle {
  /** What it's flagged for right now. */
  flagLabels: string[];
}

export interface VehicleCharacterRef {
  id: string;
  displayName: string;
  membershipId: string;
}

export interface VehicleSummary extends Vehicle {
  character: VehicleCharacterRef;
  flagLabels: string[];
  /** A BOLO is out on it or on its owner. */
  hasBolo: boolean;
}

export interface License {
  id: string;
  characterId: string;
  licenseTypeId: string;
  licenseTypeName: string;
  status: string;
  issuedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  values: Record<string, unknown>;
}

export interface CivilianRecord {
  id: string;
  recordType: "citation" | "warrant" | "arrest";
  characterId: string;
  status: string | null;
  occurredAt: string;
  values: Record<string, unknown>;
}

/** A full civilian profile: character + owner + associated records. */
export interface CivilianProfile {
  character: Character;
  fields: FieldDefinition[];
  owner: OwnerSummary;
  vehicles: CharacterVehicle[];
  vehicleFields: FieldDefinition[];
  licenses: License[];
  records: CivilianRecord[];
  recordFields: Record<LeoRecordType, FieldDefinition[]>;
  /** Active BOLOs on this person or any of their vehicles. */
  bolos: Bolo[];
}

export interface VehicleFlag {
  id: string;
  vehicleId: string;
  label: string;
  reason: string | null;
  active: boolean;
  raisedByAccountId: string | null;
  raisedByName: string | null;
  clearedByAccountId: string | null;
  clearedByName: string | null;
  clearedAt: string | null;
  createdAt: string;
}

export interface VehicleNote {
  id: string;
  vehicleId: string;
  body: string;
  authorAccountId: string | null;
  authorName: string | null;
  createdAt: string;
}

export interface VehicleDetail {
  vehicle: Vehicle & { character: VehicleCharacterRef & { activeWarrants: number } };
  fields: FieldDefinition[];
  owner: OwnerSummary;
  flags: VehicleFlag[];
  notes: VehicleNote[];
  /** Active BOLOs on this vehicle or its owner. */
  bolos: Bolo[];
}

export interface CharacterInput {
  membershipId?: string;
  displayName?: string;
  idPhotoUrl?: string | null;
  values?: Record<string, unknown>;
}

export interface VehicleInput {
  characterId?: string;
  plate?: string;
  values?: Record<string, unknown>;
}

// --- dispatch (units + calls) -------------------------------------------------

/** A department as its plate shows it. */
export interface DepartmentRef {
  name: string;
  shortName: string | null;
  color: string;
}

/** An on-duty unit as shown on the dispatch board (server-resolved summary). */
export interface UnitSummary {
  id: string;
  membershipId: string;
  memberName: string;
  robloxUserId: string | null;
  departmentId: string | null;
  department: DepartmentRef | null;
  callsign: string | null;
  status: string;
  assignedCallId: string | null;
  assignedCallNumber: number | null;
  onDutyAt: string;
  statusSince: string;
}

export interface UnitStatusEntry {
  id: string;
  unitId: string;
  status: string;
  note: string | null;
  createdAt: string;
}

/** A dispatch call row (the authoritative fields, no board-only aggregates). */
export interface CallRow {
  id: string;
  callNumber: number;
  type: string;
  priority: string;
  description: string;
  location: string | null;
  postal: string | null;
  status: CallStatus;
  /** The vehicle it's about. */
  plate: string | null;
  externalRef: string | null;
  closingSummary: string | null;
  createdByAccountId: string | null;
  createdAt: string;
  resolvedAt: string | null;
  cancelledAt: string | null;
}

/** A dispatch call with its assigned units and note count (board list item). */
export interface Call extends CallRow {
  units: UnitSummary[];
  noteCount: number;
}

export interface CallVehicle {
  id: string;
  plate: string;
  ownerId: string;
  ownerName: string | null;
  /** The community's own vehicle fields (make, model, colour…). */
  values: Record<string, unknown>;
  bolos: Bolo[];
}

export interface CallNote {
  id: string;
  callId: string;
  body: string;
  authorAccountId: string | null;
  authorName: string | null;
  createdAt: string;
}

export interface CallDetail {
  call: CallRow;
  units: UnitSummary[];
  /** Whatever is registered on the call's plate, if this member may look vehicles up. */
  vehicle: CallVehicle | null;
  notes: CallNote[];
}

export interface CadDispatchSnapshot {
  units: UnitSummary[];
  calls: Call[];
  panics: PanicAlert[];
}

export interface CadBootstrap {
  cad: CadAccess;
  dispatch: CadDispatchSnapshot | null;
}

export type CadRealtimeEvent =
  | {
      type: "dispatch.snapshot" | "dispatch.updated";
      snapshot: CadDispatchSnapshot;
      sentAt: string;
    }
  | {
      type: "access.changed";
      reason: string;
      sentAt: string;
    };

export interface GoOnDutyInput {
  departmentId?: string | null;
  callsign?: string | null;
}

export interface CallInput {
  type?: string;
  priority?: string;
  description?: string;
  location?: string | null;
  postal?: string | null;
  plate?: string | null;
  status?: CallStatus;
  externalRef?: string | null;
  /** New calls only: the units to send with it. For whoever runs the board. */
  unitIds?: string[];
  /** New calls only: put your own unit on it. */
  attachOwnUnit?: boolean;
}

// --- law-enforcement records (citation / warrant / arrest) -------------------

export type LeoRecordType = "citation" | "warrant" | "arrest";

export interface RecordCharacterRef {
  id: string;
  displayName: string;
  membershipId: string;
}

/** A citation/warrant/arrest row from the civilian-records model. */
export interface LeoRecord {
  id: string;
  recordType: LeoRecordType;
  characterId: string;
  status: string | null;
  occurredAt: string;
  issuedByAccountId: string | null;
  values: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/** A record row as listed community-wide (with its subject + owner summary). */
export interface LeoRecordSummary extends LeoRecord {
  character: RecordCharacterRef;
  owner: OwnerSummary;
  issuedByName: string | null;
}

export interface LeoRecordDetail {
  record: LeoRecord & { character: RecordCharacterRef; issuedByName: string | null };
  fields: FieldDefinition[];
  owner: OwnerSummary;
}

export interface RecordInput {
  characterId?: string;
  status?: string;
  occurredAt?: string;
  values?: Record<string, unknown>;
}

// --- BOLOs -------------------------------------------------------------------

/** The character (person) or vehicle a BOLO targets, plus live-match join keys. */
export interface BoloSubject {
  type: BoloType;
  characterId: string | null;
  characterName: string | null;
  ownerRobloxUserId: string | null;
  ownerName: string | null;
  vehicleId: string | null;
  vehiclePlate: string | null;
}

export interface Bolo {
  id: string;
  type: BoloType;
  characterId: string | null;
  vehicleId: string | null;
  title: string;
  description: string | null;
  reason: string | null;
  active: boolean;
  /** Derived: active but past its expiry (server-computed, never stored). */
  expired: boolean;
  expiresAt: string | null;
  createdByAccountId: string | null;
  deactivatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  subject: BoloSubject;
}

export interface BoloInput {
  type?: BoloType;
  characterId?: string;
  vehicleId?: string;
  title?: string;
  description?: string | null;
  reason?: string | null;
  expiresAt?: string | null;
}

// --- MDT search --------------------------------------------------------------

export interface SearchCharacter {
  id: string;
  displayName: string;
  idPhotoUrl: string | null;
  ownerName: string;
  ownerRobloxUserId: string | null;
  hasBolo: boolean;
}

export interface SearchVehicle {
  id: string;
  plate: string;
  characterId: string;
  characterName: string;
  hasBolo: boolean;
}

export interface SearchRecord {
  id: string;
  recordType: LeoRecordType;
  status: string | null;
  occurredAt: string;
  characterId: string;
  characterName: string;
}

export interface SearchBolo {
  id: string;
  type: BoloType;
  title: string;
  characterName: string | null;
  vehiclePlate: string | null;
  /** When it lapses; null means it runs until someone deactivates it. Search only
   *  returns BOLOs that are active and unexpired. */
  expiresAt: string | null;
}

export interface SearchResults {
  query: string;
  characters: SearchCharacter[];
  vehicles: SearchVehicle[];
  citations: SearchRecord[];
  warrants: SearchRecord[];
  arrests: SearchRecord[];
  bolos: SearchBolo[];
}

// --- Fire/EMS incident reports -----------------------------------------------

export interface IncidentReport {
  id: string;
  incidentNumber: number;
  type: string;
  status: CadIncidentStatus;
  callId: string | null;
  departmentId: string | null;
  title: string;
  narrative: string | null;
  location: string | null;
  postal: string | null;
  occurredAt: string;
  filedAt: string | null;
  authorAccountId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** An incident row as listed (with author + linked call/department + child counts). */
export interface IncidentSummary extends IncidentReport {
  authorName: string | null;
  department: DepartmentRef | null;
  callNumber: number | null;
  patientNoteCount: number;
  rescueLogCount: number;
}

export interface PatientNote {
  id: string;
  incidentId: string;
  patientName: string | null;
  patientCharacterId: string | null;
  patientCharacterName: string | null;
  chiefComplaint: string | null;
  vitals: PatientVitals | null;
  transport: string | null;
  narrative: string;
  authorAccountId: string | null;
  authorName: string | null;
  createdAt: string;
}

export interface RescueLog {
  id: string;
  incidentId: string;
  description: string;
  outcome: string | null;
  occurredAt: string;
  authorAccountId: string | null;
  authorName: string | null;
  createdAt: string;
}

export interface IncidentDetail {
  incident: IncidentReport & { authorName: string | null };
  department: DepartmentRef | null;
  call: { id: string; callNumber: number; type: string; status: CallStatus } | null;
  patientCareNotesEnabled: boolean;
  patientNotes: PatientNote[];
  rescueLogs: RescueLog[];
}

export interface IncidentListResponse {
  incidents: IncidentSummary[];
  patientCareNotesEnabled: boolean;
}

export interface IncidentInput {
  type?: string;
  title?: string;
  narrative?: string | null;
  location?: string | null;
  postal?: string | null;
  occurredAt?: string;
  callId?: string | null;
  departmentId?: string | null;
}

export interface PatientNoteInput {
  patientName?: string | null;
  patientCharacterId?: string | null;
  chiefComplaint?: string | null;
  vitals?: PatientVitals | null;
  transport?: string | null;
  narrative: string;
}

export interface RescueLogInput {
  description: string;
  outcome?: string | null;
  occurredAt?: string;
}

// --- CAD history -------------------------------------------------------------

export interface HistoryEntry {
  entityType: CadHistoryEntityType;
  id: string;
  title: string;
  subtitle: string | null;
  status: string | null;
  occurredAt: string;
  characterId: string | null;
  characterName: string | null;
  callId: string | null;
  callNumber: number | null;
  /** When the shift began. Only shifts have one. */
  startedAt: string | null;
}

export interface HistoryResponse {
  entries: HistoryEntry[];
  total: number;
  limit: number;
  offset: number;
  /** Effective retention window in days (null = unlimited); older history isn't shown. */
  retentionDays: number | null;
}

export interface HistoryQuery {
  types?: CadHistoryEntityType[];
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

/** Build a query string, skipping empty/undefined params. */
function qs(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, value);
  }
  const out = search.toString();
  return out ? `?${out}` : "";
}

async function request<T>(path: string, options?: RequestInit, baseUrl = env.apiUrl): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    credentials: "include",
    ...options,
    headers: {
      ...(options?.body ? { "content-type": "application/json" } : {}),
      ...options?.headers
    }
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

async function toApiError(response: Response) {
  try {
    const payload = (await response.json()) as ApiErrorPayload;
    if (payload?.error?.code && payload.error.message) {
      return new ApiError(response.status, payload);
    }
  } catch {
    // Non-JSON error body — fall through to a generic error.
  }

  return new ApiError(response.status, {
    error: {
      code: "internal_error",
      message: `Request failed with status ${response.status}`
    }
  });
}

/** Upload an image to the CDN service and return its public URL. */
async function uploadImageDetailed(file: File): Promise<{ url: string; key: string }> {
  const form = new FormData();
  form.append("file", file);

  const response = await fetch(`${env.cdnUrl}/v1/images`, {
    method: "POST",
    credentials: "include",
    body: form
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  const data = (await response.json()) as { url: string; key: string };
  return { url: data.url, key: data.key };
}

async function uploadImage(file: File): Promise<string> {
  return (await uploadImageDetailed(file)).url;
}

/** Register a just-uploaded image into the community's scoped media library. Used by
 * the CAD civilian/record forms so staff uploads show up in the CMS media library. */
export interface RegisterImageInput {
  scope: ImageScope;
  url: string;
  cdnKey?: string | null;
  label?: string | null;
  subjectType?: string | null;
  subjectId?: string | null;
  fieldKey?: string | null;
}

function jsonBody(value: unknown): RequestInit {
  return { method: "POST", body: JSON.stringify(value) };
}

export const api = {
  uploadImage,
  uploadImageDetailed,

  registerScopedImage: (input: RegisterImageInput) =>
    request<{ image: { id: string; url: string } }>("/v1/images", {
      method: "POST",
      body: JSON.stringify(input)
    }),

  getCommunity: () => request<TopBarDetail>("/v1/community"),

  getCadAccess: () =>
    request<{ cad: CadAccess }>("/v1/cad/access").then((res) => res.cad),

  getCadBootstrap: () =>
    request<CadBootstrap>("/v1/cad/bootstrap"),

  // --- panic (shared with the radio) -----------------------------------------

  raisePanic: () => request<{ ok: true }>("/v1/panic", jsonBody({})),

  acknowledgePanic: (panicId: string) =>
    request<{ ok: true }>(`/v1/panic/${panicId}/acknowledge`, jsonBody({})),

  clearPanic: (panicId: string) =>
    request<{ ok: true }>(`/v1/panic/${panicId}/clear`, jsonBody({})),

  // --- activity feed (audit projection; cad.records.read) --------------------

  getActivity: (objectType: string, objectId: string) =>
    request<{ entries: CadActivityEntry[] }>(
      `/v1/cad/activity${qs({ objectType, objectId })}`
    ).then((res) => res.entries),

  /**
   * Initial live snapshot from the game-integration service (apps/integrations).
   * CAD-access enforced server-side; `state` is `null` until the first
   * poll. The SSE stream ({@link liveStreamUrl}) pushes every update after.
   */
  getLiveSnapshot: () =>
    request<{ state: LiveServerState | null }>(
      "/v1/live/snapshot",
      undefined,
      env.integrationsUrl
    ).then((res) => res.state),

  // --- civilians (characters) ----------------------------------------------

  searchCivilians: (search?: string) =>
    request<{ characters: CivilianSummary[]; fields: FieldDefinition[] }>(
      `/v1/cad/civilians${qs({ search })}`
    ),

  findCharacters: (search?: string) =>
    request<{ characters: CharacterName[] }>(`/v1/cad/character-names${qs({ search })}`).then(
      (res) => res.characters
    ),

  getCivilian: (characterId: string) =>
    request<CivilianProfile>(`/v1/cad/civilians/${characterId}`),

  createCivilian: (body: CharacterInput) =>
    request<{ character: Character }>(
      "/v1/cad/civilians",
      jsonBody(body)
    ).then((res) => res.character),

  updateCivilian: (characterId: string, body: CharacterInput) =>
    request<{ character: Character }>(`/v1/cad/civilians/${characterId}`, {
      method: "PATCH",
      body: JSON.stringify(body)
    }).then((res) => res.character),

  searchMembers: (search?: string) =>
    request<{ members: OwnerSummary[] }>(
      `/v1/cad/members${qs({ search })}`
    ).then((res) => res.members),

  // --- vehicles -------------------------------------------------------------

  searchVehicles: (params: { search?: string; plate?: string; owner?: string }) =>
    request<{ vehicles: VehicleSummary[]; fields: FieldDefinition[] }>(
      `/v1/cad/vehicles${qs(params)}`
    ),

  getVehicle: (vehicleId: string) =>
    request<VehicleDetail>(`/v1/cad/vehicles/${vehicleId}`),

  createVehicle: (body: VehicleInput) =>
    request<{ vehicle: Vehicle }>("/v1/cad/vehicles", jsonBody(body)).then((res) => res.vehicle),

  updateVehicle: (vehicleId: string, body: VehicleInput) =>
    request<{ vehicle: Vehicle }>(`/v1/cad/vehicles/${vehicleId}`, {
      method: "PATCH",
      body: JSON.stringify(body)
    }).then((res) => res.vehicle),

  addVehicleFlag: (vehicleId: string, body: { label: string; reason?: string | null }) =>
    request<{ flag: VehicleFlag }>(
      `/v1/cad/vehicles/${vehicleId}/flags`,
      jsonBody(body)
    ).then((res) => res.flag),

  clearVehicleFlag: (vehicleId: string, flagId: string) =>
    request<{ flag: VehicleFlag }>(
      `/v1/cad/vehicles/${vehicleId}/flags/${flagId}/clear`,
      { method: "POST" }
    ).then((res) => res.flag),

  addVehicleNote: (vehicleId: string, body: string) =>
    request<{ note: VehicleNote }>(
      `/v1/cad/vehicles/${vehicleId}/notes`,
      jsonBody({ body })
    ).then((res) => res.note),

  removeVehicleNote: (vehicleId: string, noteId: string) =>
    request<{ ok: true }>(`/v1/cad/vehicles/${vehicleId}/notes/${noteId}`, {
      method: "DELETE"
    }),

  // --- lookup datasets ------------------------------------------------------

  getCadDataset: (datasetId: string) =>
    request<{ dataset: CadDataset }>(`/v1/cad/datasets/${datasetId}`).then((res) => res.dataset),

  // --- dispatch: units ------------------------------------------------------

  listUnits: () =>
    request<{ units: UnitSummary[] }>("/v1/cad/units").then((res) => res.units),

  goOnDuty: (body: GoOnDutyInput) =>
    request<{ unit: { id: string } }>("/v1/cad/units", jsonBody(body)).then((res) => res.unit),

  setUnitStatus: (unitId: string, body: { status: string; note?: string | null }) =>
    request<{ unit: { id: string } }>(`/v1/cad/units/${unitId}/status`, {
      method: "PATCH",
      body: JSON.stringify(body)
    }),

  goOffDuty: (unitId: string) =>
    request<{ ok: true }>(`/v1/cad/units/${unitId}/off-duty`, {
      method: "POST"
    }),

  getUnitHistory: (unitId: string) =>
    request<{ history: UnitStatusEntry[] }>(
      `/v1/cad/units/${unitId}/history`
    ).then((res) => res.history),

  // --- dispatch: calls ------------------------------------------------------

  listCalls: (status?: CallStatus) =>
    request<{ calls: Call[] }>(`/v1/cad/calls${qs({ status })}`).then((res) => res.calls),

  getCall: (callId: string) =>
    request<CallDetail>(`/v1/cad/calls/${callId}`),

  createCall: (body: CallInput) =>
    request<{ call: CallRow }>("/v1/cad/calls", jsonBody(body)).then((res) => res.call),

  updateCall: (callId: string, body: CallInput) =>
    request<{ call: CallRow }>(`/v1/cad/calls/${callId}`, {
      method: "PATCH",
      body: JSON.stringify(body)
    }).then((res) => res.call),

  /** Set a call's working status (pending/assigned/active); close/cancel end a call. */
  setCallStatus: (callId: string, status: CallStatus) =>
    request<{ call: CallRow }>(
      `/v1/cad/calls/${callId}/status`,
      jsonBody({ status })
    ).then((res) => res.call),

  assignUnit: (callId: string, unitId: string) =>
    request<{ ok: true }>(`/v1/cad/calls/${callId}/assign`, jsonBody({ unitId })),

  clearUnitFromCall: (callId: string, unitId: string) =>
    request<{ ok: true }>(`/v1/cad/calls/${callId}/clear-unit`, jsonBody({ unitId })),

  addCallNote: (callId: string, body: string) =>
    request<{ note: CallNote }>(
      `/v1/cad/calls/${callId}/notes`,
      jsonBody({ body })
    ).then((res) => res.note),

  closeCall: (callId: string, closingSummary?: string | null) =>
    request<{ call: CallRow }>(
      `/v1/cad/calls/${callId}/close`,
      jsonBody({ closingSummary })
    ).then((res) => res.call),

  cancelCall: (callId: string) =>
    request<{ call: CallRow }>(`/v1/cad/calls/${callId}/cancel`, {
      method: "POST"
    }).then((res) => res.call),

  // --- law-enforcement records (citation / warrant / arrest) ---------------

  listRecords: (
    recordType: LeoRecordType,
    params: { search?: string; status?: string; characterId?: string } = {}
  ) =>
    request<{ records: LeoRecordSummary[]; fields: FieldDefinition[] }>(
      `/v1/cad/records/${recordType}${qs(params)}`
    ),

  getRecord: (recordType: LeoRecordType, recordId: string) =>
    request<LeoRecordDetail>(`/v1/cad/records/${recordType}/${recordId}`),

  createRecord: (recordType: LeoRecordType, body: RecordInput) =>
    request<{ record: LeoRecord }>(
      `/v1/cad/records/${recordType}`,
      jsonBody(body)
    ).then((res) => res.record),

  updateRecord: (recordType: LeoRecordType, recordId: string, body: RecordInput) =>
    request<{ record: LeoRecord }>(`/v1/cad/records/${recordType}/${recordId}`, {
      method: "PATCH",
      body: JSON.stringify(body)
    }).then((res) => res.record),

  setRecordStatus: (recordType: LeoRecordType, recordId: string, status: string) =>
    request<{ record: LeoRecord }>(
      `/v1/cad/records/${recordType}/${recordId}/status`,
      jsonBody({ status })
    ).then((res) => res.record),

  // --- BOLOs ----------------------------------------------------------------

  listBolos: (
    params: { status?: string; type?: string; characterId?: string; vehicleId?: string } = {}
  ) =>
    request<{ bolos: Bolo[] }>(`/v1/cad/bolos${qs(params)}`).then((res) => res.bolos),

  getBolo: (boloId: string) =>
    request<{ bolo: Bolo }>(`/v1/cad/bolos/${boloId}`).then((res) => res.bolo),

  createBolo: (body: BoloInput) =>
    request<{ bolo: Bolo }>("/v1/cad/bolos", jsonBody(body)).then((res) => res.bolo),

  updateBolo: (boloId: string, body: BoloInput) =>
    request<{ bolo: Bolo }>(`/v1/cad/bolos/${boloId}`, {
      method: "PATCH",
      body: JSON.stringify(body)
    }).then((res) => res.bolo),

  deactivateBolo: (boloId: string) =>
    request<{ bolo: Bolo }>(`/v1/cad/bolos/${boloId}/deactivate`, {
      method: "POST"
    }).then((res) => res.bolo),

  // --- MDT search -----------------------------------------------------------

  search: (q: string) =>
    request<SearchResults>(`/v1/cad/search${qs({ q })}`),

  // --- Fire/EMS incident reports -------------------------------------------

  listIncidents: (params: { status?: string; type?: string } = {}) =>
    request<IncidentListResponse>(`/v1/cad/incidents${qs(params)}`),

  getIncident: (incidentId: string) =>
    request<IncidentDetail>(`/v1/cad/incidents/${incidentId}`),

  createIncident: (body: IncidentInput) =>
    request<{ incident: IncidentReport }>(
      "/v1/cad/incidents",
      jsonBody(body)
    ).then((res) => res.incident),

  updateIncident: (incidentId: string, body: IncidentInput) =>
    request<{ incident: IncidentReport }>(`/v1/cad/incidents/${incidentId}`, {
      method: "PATCH",
      body: JSON.stringify(body)
    }).then((res) => res.incident),

  fileIncident: (incidentId: string) =>
    request<{ incident: IncidentReport }>(
      `/v1/cad/incidents/${incidentId}/file`,
      { method: "POST" }
    ).then((res) => res.incident),

  deleteIncident: (incidentId: string) =>
    request<{ ok: true }>(`/v1/cad/incidents/${incidentId}`, {
      method: "DELETE"
    }),

  addPatientNote: (incidentId: string, body: PatientNoteInput) =>
    request<{ note: PatientNote }>(
      `/v1/cad/incidents/${incidentId}/patient-notes`,
      jsonBody(body)
    ).then((res) => res.note),

  removePatientNote: (incidentId: string, noteId: string) =>
    request<{ ok: true }>(
      `/v1/cad/incidents/${incidentId}/patient-notes/${noteId}`,
      { method: "DELETE" }
    ),

  addRescueLog: (incidentId: string, body: RescueLogInput) =>
    request<{ entry: RescueLog }>(
      `/v1/cad/incidents/${incidentId}/rescue-logs`,
      jsonBody(body)
    ).then((res) => res.entry),

  removeRescueLog: (incidentId: string, entryId: string) =>
    request<{ ok: true }>(
      `/v1/cad/incidents/${incidentId}/rescue-logs/${entryId}`,
      { method: "DELETE" }
    ),

  // --- CAD history ----------------------------------------------------------

  listHistory: (query: HistoryQuery = {}) =>
    request<HistoryResponse>(
      `/v1/cad/history${qs({
        types: query.types && query.types.length > 0 ? query.types.join(",") : undefined,
        from: query.from,
        to: query.to,
        limit: query.limit !== undefined ? String(query.limit) : undefined,
        offset: query.offset !== undefined ? String(query.offset) : undefined
      })}`
    )
};

/** SSE endpoint on the integrations service for the server's live state. */
export function liveStreamUrl(): string {
  return `${env.integrationsUrl}/v1/live`;
}

/** WebSocket endpoint on the platform API for authoritative CAD state updates. */
export function cadRealtimeUrl(): string {
  return websocketUrl(`${env.apiUrl}/v1/cad/realtime`);
}
