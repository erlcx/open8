import { websocketUrl, type TopBarDetail } from "@open8/app-shell";
import { ApiError, type ApiErrorPayload } from "@open8/api-client";
import type {
  RadioChannelAccessSubject,
  RadioDepartment,
  RadioPresenceEvent,
  RadioTransmitMode
} from "@open8/types";

import { env } from "./env";

export { ApiError } from "@open8/api-client";
export type { RadioPresenceEvent } from "@open8/types";

/**
 * The member's resolved capability for one channel (server-authoritative). `visible`
 * gates whether the channel appears at all; `canJoin`/`canSpeak` are the media grants
 * stamped into the LiveKit token; `lockedOut` distinguishes "you'd have access but the
 * channel is locked" from a plain denial.
 */
export interface ChannelCapability {
  visible: boolean;
  canJoin: boolean;
  canSpeak: boolean;
  lockedOut: boolean;
  /** Priority speaker here: ducks others on an open channel, preempts on a `single` one. */
  priority: boolean;
  /** True when a staff mute — not a missing grant — is what's blocking speech. */
  mutedByStaff: boolean;
}

export interface RadioCategory {
  id: string;
  name: string;
  position: number;
}

/** A per-channel access rule (managers only). */
export interface RadioAccessRule {
  id: string;
  channelId: string;
  subjectType: RadioChannelAccessSubject;
  subjectId: string | null;
  canJoin: boolean;
  canSpeak: boolean;
  priority: boolean;
}

/** A visible channel in the member's tree, with their resolved capability. */
export interface RadioChannelNode {
  id: string;
  categoryId: string | null;
  name: string;
  slug: string;
  description: string | null;
  position: number;
  locked: boolean;
  transmitMode: RadioTransmitMode;
  userLimit: number | null;
  isDefault: boolean;
  capability: ChannelCapability;
  /** Only present for `radio.channels.manage` holders (the in-app editor reads them). */
  accessRules?: RadioAccessRule[];
}

/** The member's Radio tree plus their staff capabilities. */
export interface RadioTree {
  categories: RadioCategory[];
  channels: RadioChannelNode[];
  viewer: {
    membershipId: string;
    canManage: boolean;
    canModerate: boolean;
    /** True when staff have muted the viewer, so the UI can say so plainly. */
    mutedByStaff: boolean;
  };
}

/** The resolved identity + LiveKit connection details returned by the join mint. */
export interface JoinResponse {
  token: string;
  url: string;
  room: string;
  identity: {
    membershipId: string;
    displayName: string;
    name: string;
    callsign: string | null;
    avatarUrl: string | null;
    department: RadioDepartment | null;
  };
  channel: { id: string; slug: string; name: string; transmitMode: RadioTransmitMode };
  capability: ChannelCapability;
  expiresInSeconds: number;
}

/** A department option for the access-rule subject picker. */
export interface DepartmentOption {
  id: string;
  name: string;
  shortName: string | null;
  slug: string;
}

/** A rank option for the access-rule subject picker. */
export interface RankOption {
  id: string;
  name: string;
  departmentId: string | null;
  position: number;
  systemKey: string | null;
}

export interface ChannelInput {
  name?: string;
  description?: string | null;
  categoryId?: string | null;
  locked?: boolean;
  transmitMode?: RadioTransmitMode;
  userLimit?: number | null;
  isDefault?: boolean;
}

export interface AccessRuleInput {
  subjectType: RadioChannelAccessSubject;
  subjectId?: string | null;
  canJoin: boolean;
  canSpeak: boolean;
  priority: boolean;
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

function jsonBody(value: unknown): RequestInit {
  return { method: "POST", body: JSON.stringify(value) };
}

export const api = {
  getCommunity: () => request<TopBarDetail>("/v1/community"),

  getTree: () =>
    request<RadioTree>("/v1/radio/channels"),

  // --- voice connection ------------------------------------------------------

  /** Like joining, with a token that can only hear the channel. */
  listen: (channelId: string) =>
    request<JoinResponse>(`/v1/radio/channels/${channelId}/listen`, { method: "POST" }),
  join: (channelId: string) =>
    request<JoinResponse>(`/v1/radio/channels/${channelId}/join`, { method: "POST" }),

  // --- panic -----------------------------------------------------------------

  raisePanic: () => request<{ ok: true }>("/v1/panic", { method: "POST" }),

  answerPanic: (panicId: string) =>
    request<{ ok: true }>(`/v1/panic/${panicId}/acknowledge`, { method: "POST" }),

  clearPanic: (panicId: string) =>
    request<{ ok: true }>(`/v1/panic/${panicId}/clear`, { method: "POST" }),

  // --- category management (radio.channels.manage) --------------------------

  createCategory: (body: { name: string; position?: number }) =>
    request<{ category: RadioCategory }>(
      "/v1/radio/categories",
      jsonBody(body)
    ).then((res) => res.category),

  updateCategory: (categoryId: string, body: { name?: string; position?: number }) =>
    request<{ category: RadioCategory }>(`/v1/radio/categories/${categoryId}`, {
      method: "PATCH",
      body: JSON.stringify(body)
    }).then((res) => res.category),

  deleteCategory: (categoryId: string) =>
    request<{ deleted: true }>(`/v1/radio/categories/${categoryId}`, {
      method: "DELETE"
    }),

  // --- channel management (radio.channels.manage) ---------------------------

  createChannel: (body: ChannelInput) =>
    request<{ channel: RadioChannelNode }>(
      "/v1/radio/channels",
      jsonBody(body)
    ).then((res) => res.channel),

  updateChannel: (channelId: string, body: ChannelInput) =>
    request<{ channel: RadioChannelNode }>(`/v1/radio/channels/${channelId}`, {
      method: "PATCH",
      body: JSON.stringify(body)
    }).then((res) => res.channel),

  moveChannel: (channelId: string, body: { categoryId?: string | null; position?: number }) =>
    request<{ channel: RadioChannelNode }>(
      `/v1/radio/channels/${channelId}/move`,
      jsonBody(body)
    ).then((res) => res.channel),

  lockChannel: (channelId: string) =>
    request<{ channel: RadioChannelNode }>(
      `/v1/radio/channels/${channelId}/lock`,
      { method: "POST" }
    ).then((res) => res.channel),

  unlockChannel: (channelId: string) =>
    request<{ channel: RadioChannelNode }>(
      `/v1/radio/channels/${channelId}/unlock`,
      { method: "POST" }
    ).then((res) => res.channel),

  deleteChannel: (channelId: string) =>
    request<{ channel: RadioChannelNode }>(`/v1/radio/channels/${channelId}`, {
      method: "DELETE"
    }),

  setAccessRules: (channelId: string, rules: AccessRuleInput[]) =>
    request<{ accessRules: RadioAccessRule[] }>(
      `/v1/radio/channels/${channelId}/access`,
      { method: "PUT", body: JSON.stringify({ rules }) }
    ).then((res) => res.accessRules),

  // --- moderation (radio.members.moderate) ----------------------------------

  moveMember: (membershipId: string, body: { fromChannelId: string; toChannelId: string }) =>
    request<{ moved: true }>(`/v1/radio/members/${membershipId}/move`, jsonBody(body)),

  muteMember: (
    membershipId: string,
    body: { channelId?: string | null; muted: boolean; reason?: string | null }
  ) =>
    request<{ muted: boolean }>(`/v1/radio/members/${membershipId}/mute`, jsonBody(body)),

  disconnectMember: (membershipId: string, body: { channelId: string }) =>
    request<{ disconnected: true }>(`/v1/radio/members/${membershipId}/disconnect`, jsonBody(body)),

  // --- subject pickers (real departments/ranks APIs) ------------------------
  // Gated by CMS department/rank read on the API; a radio-only manager without
  // those CMS permissions gets a 403 and the picker degrades to "everyone" only.

  listDepartments: () =>
    request<{ departments: DepartmentOption[] }>("/v1/departments").then((res) => res.departments),

  listRanks: () =>
    request<{ ranks: RankOption[] }>("/v1/ranks").then((res) => res.ranks)
};

/** WebSocket endpoint on the platform API for authoritative Radio presence. */
export function radioRealtimeUrl(): string {
  return websocketUrl(`${env.apiUrl}/v1/radio/realtime`);
}
