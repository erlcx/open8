import { env } from "./env";

/**
 * Client for the platform API's `/internal/discord/*` routes. Every slash
 * command and gateway event acts through these — the acting Discord user is
 * authorized API-side against their linked Open8 account.
 */

/** An API error with a user-presentable message (shown in ephemeral replies). */
export class ApiCallError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ApiCallError";
    this.code = code;
  }
}

async function call<T>(path: string, body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${env.apiServiceUrl}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-internal-secret": env.internalSecret
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000)
    });
  } catch {
    throw new ApiCallError("unreachable", "Open8 is unreachable right now. Try again in a moment.");
  }

  const payload = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string; details?: unknown };
  } | null;

  if (!response.ok) {
    // Validation errors carry the human-readable text in `details`.
    const detail =
      typeof payload?.error?.details === "string" ? payload.error.details : undefined;
    throw new ApiCallError(
      payload?.error?.code ?? "internal_error",
      detail ?? payload?.error?.message ?? "Something went wrong. Please try again later."
    );
  }
  return payload as T;
}

export interface ResolvedMember {
  communityName: string;
  membershipId: string;
  memberName: string;
}

export function resolveMember(guildId: string, discordUserId: string) {
  return call<ResolvedMember>("/internal/discord/resolve-member", { guildId, discordUserId });
}

export interface SyncTarget {
  membershipId: string;
  memberName: string;
}

export function resolveSyncTarget(
  guildId: string,
  actorDiscordUserId: string,
  targetDiscordUserId: string
) {
  return call<SyncTarget>("/internal/discord/commands/sync-target", {
    guildId,
    actorDiscordUserId,
    targetDiscordUserId
  });
}

export interface WhoisResult {
  memberName: string;
  status: string;
  joinedAt: string | null;
  robloxUsername: string | null;
  communityRank: string | null;
  departments: { name: string; rank: string | null }[];
  profileUrl: string;
}

export function whois(guildId: string, actorDiscordUserId: string, targetDiscordUserId: string) {
  return call<WhoisResult>("/internal/discord/commands/whois", {
    guildId,
    actorDiscordUserId,
    targetDiscordUserId
  });
}

export interface RosterResult {
  departmentName: string;
  ranks: { name: string; members: string[] }[];
  unranked: string[];
}

export function roster(guildId: string, actorDiscordUserId: string, department: string) {
  return call<RosterResult>("/internal/discord/commands/roster", {
    guildId,
    actorDiscordUserId,
    department
  });
}

export interface ApplyResult {
  communityName: string;
  applyUrl: string;
  forms: { title: string; kind: string; department: string | null; url: string }[];
}

export function openApplications(guildId: string) {
  return call<ApplyResult>("/internal/discord/commands/apply", { guildId });
}

export interface RankStepResult {
  memberName: string;
  rankName: string | null;
  previousRankName: string | null;
  removed: boolean;
  departmentName: string | null;
}

export function rankStep(input: {
  guildId: string;
  actorDiscordUserId: string;
  targetDiscordUserId: string;
  direction: "promote" | "demote";
  department?: string;
  reason?: string;
}) {
  return call<RankStepResult>("/internal/discord/commands/rank-step", { ...input });
}

export function suspendMember(input: {
  guildId: string;
  actorDiscordUserId: string;
  targetDiscordUserId: string;
  reason?: string;
}) {
  return call<{ memberName: string }>("/internal/discord/commands/suspend", { ...input });
}

// --- autocomplete --------------------------------------------------------------

export type AutocompleteKind =
  | "duty-department"
  | "duty-callsign"
  | "duty-status"
  | "department"
  | "own-character"
  | "character";

export function autocomplete(input: {
  guildId: string;
  actorDiscordUserId: string;
  kind: AutocompleteKind;
  query?: string;
  department?: string;
}) {
  return call<{ options: { name: string; value: string }[] }>(
    "/internal/discord/autocomplete",
    { ...input }
  );
}

// --- CAD: duty + units -------------------------------------------------------

export interface DutyOnResult {
  callsign: string | null;
  departmentName: string | null;
  statusName: string;
}

export function dutyOn(input: {
  guildId: string;
  actorDiscordUserId: string;
  department?: string;
  callsign?: string;
}) {
  return call<DutyOnResult>("/internal/discord/commands/duty-on", { ...input });
}

export function dutyStatus(input: {
  guildId: string;
  actorDiscordUserId: string;
  status: string;
  note?: string;
}) {
  return call<{ callsign: string | null; statusName: string }>(
    "/internal/discord/commands/duty-status",
    { ...input }
  );
}

export function dutyOff(guildId: string, actorDiscordUserId: string) {
  return call<{ callsign: string | null }>("/internal/discord/commands/duty-off", {
    guildId,
    actorDiscordUserId
  });
}

export interface UnitsBoard {
  communityName: string;
  units: {
    memberName: string;
    callsign: string | null;
    departmentName: string | null;
    statusName: string;
    assignedCallNumber: number | null;
  }[];
}

export function unitsBoard(guildId: string, actorDiscordUserId: string) {
  return call<UnitsBoard>("/internal/discord/commands/units", { guildId, actorDiscordUserId });
}

// --- Quick create (schema-driven modals) --------------------------------------

export type QuickCreateKind = "character" | "vehicle" | "citation" | "warrant" | "arrest";

export interface QuickCreateModalField {
  key: string;
  label: string;
  required: boolean;
  paragraph: boolean;
  placeholder?: string;
}

export interface QuickCreateSchema {
  kind: QuickCreateKind;
  characterId: string | null;
  characterName: string | null;
  fields: QuickCreateModalField[];
  omitted: number;
}

export function quickCreateSchema(input: {
  guildId: string;
  actorDiscordUserId: string;
  kind: QuickCreateKind;
  character?: string;
}) {
  return call<QuickCreateSchema>("/internal/discord/commands/quick-create-schema", { ...input });
}

export function quickCreate(input: {
  guildId: string;
  actorDiscordUserId: string;
  kind: QuickCreateKind;
  characterId?: string;
  name?: string;
  plate?: string;
  values: Record<string, string>;
}) {
  return call<{ label: string; url: string }>("/internal/discord/commands/quick-create", {
    ...input
  });
}

export interface ApplicationReviewResult {
  decision: "accept" | "deny";
  formTitle: string;
  applicantName: string;
}

export function reviewApplication(input: {
  guildId: string;
  actorDiscordUserId: string;
  responseId: string;
  decision: "accept" | "deny";
}) {
  return call<ApplicationReviewResult>("/internal/discord/commands/application-review", {
    ...input
  });
}
