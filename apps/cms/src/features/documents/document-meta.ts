import type { DocumentStatus, DocumentVisibility } from "@openten8/types";

type BadgeVariant = "success" | "warning" | "info" | "neutral" | "destructive";

export const documentStatusLabel: Record<DocumentStatus, string> = {
  draft: "Draft",
  published: "Published"
};

export const documentStatusBadge: Record<DocumentStatus, BadgeVariant> = {
  draft: "neutral",
  published: "success"
};

export const documentVisibilityLabel: Record<DocumentVisibility, string> = {
  members: "All members",
  department: "Department",
  rank: "Specific ranks",
  staff: "Staff only"
};

export const documentVisibilityHint: Record<DocumentVisibility, string> = {
  members: "Every active member can read this once it's published.",
  department: "Only members assigned to the chosen department can read this.",
  rank: "Only members holding one of the chosen ranks can read this.",
  staff: "Only people who can manage documents can read this."
};
