import { Badge, Tooltip, TooltipContent, TooltipTrigger } from "@openten8/ui";
import type { DocumentVisibility } from "@openten8/types";

import type { DocumentAudienceOptions } from "../lib/api";

/**
 * Documents and announcements share one audience rule, so they share this badge.
 *
 * "Department" and "Specific ranks" are the two answers a reader actually needs
 * spelled out — a policy library where every row says "Department" tells you
 * nothing about who can read what. Resolve the ids against the audience options
 * the editor already loads and name them; the generic label is only the fallback
 * for a viewer who can't read those options (they're manager-only).
 */
export interface AudienceTarget {
  visibility: DocumentVisibility;
  departmentId: string | null;
  visibleRankIds: string[];
}

/** The resolved audience names, or an empty list when they can't be resolved. */
export function audienceNames(
  target: AudienceTarget,
  options: DocumentAudienceOptions | undefined
): string[] {
  if (!options) return [];
  if (target.visibility === "department") {
    const department = options.departments.find((item) => item.id === target.departmentId);
    return department ? [department.name] : [];
  }
  if (target.visibility === "rank") {
    return target.visibleRankIds.flatMap((id) => {
      const rank = options.ranks.find((item) => item.id === id);
      if (!rank) return [];
      return [rank.departmentName ? `${rank.departmentName} · ${rank.name}` : rank.name];
    });
  }
  return [];
}

export function AudienceBadge({
  target,
  options,
  fallbackLabel
}: {
  target: AudienceTarget;
  options: DocumentAudienceOptions | undefined;
  /** Generic label for this visibility ("Department", "Specific ranks", …). */
  fallbackLabel: string;
}) {
  const names = audienceNames(target, options);
  if (names.length === 0) {
    return <Badge variant="neutral">{fallbackLabel}</Badge>;
  }
  if (names.length === 1) {
    return <Badge variant="neutral">{names[0]}</Badge>;
  }

  return (
    <Tooltip>
      {/* `Badge` is a plain function component, so the trigger needs a host
          element of its own to hang the ref and the keyboard focus on. */}
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-flex rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Badge variant="neutral">
            {names[0]} +{names.length - 1}
          </Badge>
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <ul>
          {names.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      </TooltipContent>
    </Tooltip>
  );
}
