import type { AnnouncementStatus, AnnouncementVisibility } from "@openten8/types";

type BadgeVariant = "success" | "warning" | "info" | "neutral" | "destructive";

export const announcementStatusLabel: Record<AnnouncementStatus, string> = {
  draft: "Draft",
  published: "Published"
};

export const announcementStatusBadge: Record<AnnouncementStatus, BadgeVariant> = {
  draft: "neutral",
  published: "success"
};

export const announcementVisibilityLabel: Record<AnnouncementVisibility, string> = {
  members: "All members",
  department: "Department",
  rank: "Specific ranks",
  staff: "Staff only"
};

export const announcementVisibilityHint: Record<AnnouncementVisibility, string> = {
  members: "Every active member can read this once it's published.",
  department: "Only members assigned to the chosen department can read this.",
  rank: "Only members holding one of the chosen ranks can read this.",
  staff: "Only people who can manage announcements can read this."
};
