import type { MemberStatus } from "@open8/types";

import type { MemberStatusAction } from "../../lib/api";

export const statusLabel: Record<MemberStatus, string> = {
  active: "Active",
  suspended: "Suspended",
  removed: "Removed",
  banned: "Banned"
};

/** Badge variant used to render a member status consistently across screens. */
export const statusBadgeVariant: Record<
  MemberStatus,
  "success" | "warning" | "info" | "neutral" | "destructive"
> = {
  active: "success",
  suspended: "warning",
  removed: "neutral",
  banned: "destructive"
};

export interface StatusActionMeta {
  action: MemberStatusAction;
  label: string;
  /** Past-tense verb for the confirmation toast ("Kai was suspended"). */
  pastTense: string;
  /** Whether the action is destructive and should be visually emphasized. */
  destructive?: boolean;
  /** When true, the UI should ask for a reason before submitting. */
  requireReason?: boolean;
}

/**
 * Allowed status actions per current status. Mirrors the backend transition
 * rules in `apps/api` so the UI never offers an action the API will reject: a
 * ban is only lifted by an explicit unban, never by a sideways move to
 * suspended/removed. Members are active on invite/join/acceptance.
 */
export const statusActions: Record<MemberStatus, StatusActionMeta[]> = {
  active: [
    { action: "suspend", label: "Suspend", pastTense: "suspended", requireReason: true },
    { action: "remove", label: "Remove", pastTense: "removed", destructive: true, requireReason: true },
    { action: "ban", label: "Ban", pastTense: "banned", destructive: true, requireReason: true }
  ],
  suspended: [
    { action: "restore", label: "Restore", pastTense: "restored" },
    { action: "remove", label: "Remove", pastTense: "removed", destructive: true, requireReason: true },
    { action: "ban", label: "Ban", pastTense: "banned", destructive: true, requireReason: true }
  ],
  removed: [
    { action: "restore", label: "Restore", pastTense: "restored" },
    { action: "ban", label: "Ban", pastTense: "banned", destructive: true, requireReason: true }
  ],
  // Unbanning restores the membership to active; it's the only move a ban allows.
  banned: [{ action: "restore", label: "Unban", pastTense: "unbanned", requireReason: true }]
};

/** Human-readable label for a member-history / audit action. */
export const memberActionLabel: Record<string, string> = {
  "member.invited": "Invited",
  "member.joined": "Joined",
  "member.approved": "Approved",
  "member.suspended": "Suspended",
  "member.removed": "Removed",
  "member.banned": "Banned",
  "member.restored": "Restored",
  "member.notes_updated": "Notes updated"
};
