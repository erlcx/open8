import type { MemberStatus } from "@open8/types";
import type { StatusTone } from "@open8/ui";

import type { MemberStatusAction } from "../../lib/api";

export const statusLabel: Record<MemberStatus, string> = {
  active: "Active",
  suspended: "Suspended",
  removed: "Removed",
  banned: "Banned"
};

/** Somebody who was a member. Suspended members still are. */
export const isFormer = (status: MemberStatus) => status === "removed" || status === "banned";

/** A status is only worth a mark when it isn't active. */
export const statusTone: Record<Exclude<MemberStatus, "active">, StatusTone> = {
  suspended: "away",
  removed: "neutral",
  banned: "error"
};

export interface StatusActionMeta {
  action: MemberStatusAction;
  label: string;
  /** Past-tense verb for the confirmation toast ("Kai was suspended"). */
  pastTense: string;
  /** What it does, for the question before it. Only asked when a reason is. */
  consequence?: string;
  /** Whether the action is destructive and should be visually emphasized. */
  destructive?: boolean;
  /** When true, the UI should ask for a reason before submitting. */
  requireReason?: boolean;
}

const suspend: StatusActionMeta = {
  action: "suspend",
  label: "Suspend",
  pastTense: "suspended",
  consequence: "They can't open anything here until you restore them. They keep their departments and ranks.",
  requireReason: true
};
const remove: StatusActionMeta = {
  action: "remove",
  label: "Remove",
  pastTense: "removed",
  consequence: "They lose access right away. Restoring them later gives back their departments and ranks.",
  destructive: true,
  requireReason: true
};
const ban: StatusActionMeta = {
  action: "ban",
  label: "Ban",
  pastTense: "banned",
  consequence: "They lose access right away and can't come back until you unban them.",
  destructive: true,
  requireReason: true
};
const restore: StatusActionMeta = { action: "restore", label: "Restore", pastTense: "restored" };

/**
 * Allowed status actions per current status. Mirrors the backend transition
 * rules in `apps/api` so the UI never offers an action the API will reject: a
 * ban is only lifted by an explicit unban, never by a sideways move to
 * suspended/removed. Members are active on invite/join/acceptance.
 */
export const statusActions: Record<MemberStatus, StatusActionMeta[]> = {
  active: [suspend, remove, ban],
  suspended: [restore, remove, ban],
  removed: [restore, ban],
  // Unbanning restores the membership to active; it's the only move a ban allows.
  banned: [
    {
      action: "restore",
      label: "Unban",
      pastTense: "unbanned",
      consequence: "They're a member again right away, with the departments and ranks they had.",
      requireReason: true
    }
  ]
};
