import type {
  ApplicationFormKind,
  ApplicationFormStatus,
  ApplicationResponseStatus
} from "@openten8/types";

type BadgeVariant = "success" | "warning" | "info" | "neutral" | "destructive";

export const formKindLabel: Record<ApplicationFormKind, string> = {
  community: "Community",
  department: "Department"
};

export const formStatusLabel: Record<ApplicationFormStatus, string> = {
  draft: "Draft",
  open: "Open",
  closed: "Closed"
};

export const formStatusBadge: Record<ApplicationFormStatus, BadgeVariant> = {
  draft: "neutral",
  open: "success",
  closed: "warning"
};

export const responseStatusLabel: Record<ApplicationResponseStatus, string> = {
  submitted: "Submitted",
  under_review: "Under review",
  interview: "Interview",
  accepted: "Accepted",
  denied: "Denied",
  withdrawn: "Withdrawn"
};

export const responseStatusBadge: Record<ApplicationResponseStatus, BadgeVariant> = {
  submitted: "info",
  under_review: "warning",
  interview: "warning",
  accepted: "success",
  denied: "destructive",
  withdrawn: "neutral"
};

/** Response statuses still in the review pipeline (non-terminal). */
export const inFlightResponseStatuses: ApplicationResponseStatus[] = [
  "submitted",
  "under_review",
  "interview"
];

export function isResponseInFlight(status: ApplicationResponseStatus) {
  return inFlightResponseStatuses.includes(status);
}

/** Label for a response-event type in the review timeline. */
export const eventTypeLabel: Record<string, string> = {
  note: "Note",
  status_changed: "Status changed",
  interview: "Interview",
  decision: "Decision"
};
