import type {
  ApplicationFormStatus,
  ApplicationResponseStatus
} from "@open8/types";

import type { ApplicationResponseEvent, ApplicationResponseListItem } from "../../lib/api";

type BadgeVariant = "success" | "warning" | "info" | "neutral" | "destructive";

export const formStatusLabel: Record<ApplicationFormStatus, string> = {
  draft: "Draft",
  open: "Open",
  closed: "Closed"
};

export const formStatusBadge: Record<ApplicationFormStatus, BadgeVariant> = {
  draft: "neutral",
  open: "success",
  closed: "neutral"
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
  submitted: "warning",
  under_review: "info",
  interview: "info",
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

/** The responses nobody has decided yet, longest waiting first. */
export function undecidedResponses(responses: ApplicationResponseListItem[]) {
  return responses
    .filter((response) => isResponseInFlight(response.status))
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
}

/** How long somebody has been waiting: "Today", "3 days". */
export function waitingFor(submittedAt: string) {
  const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((midnight(new Date()) - midnight(new Date(submittedAt))) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "1 day" : `${days} days`;
}

/** What somebody did, after their name: "Dana accepted the application". */
export function eventSentence({ type, metadata }: ApplicationResponseEvent) {
  if (type === "interview") return "asked for an interview";
  if (type === "status_changed") return "started reviewing";
  if (type === "decision") return metadata.decision === "denied" ? "denied the application" : "accepted the application";
  return "wrote a note";
}
