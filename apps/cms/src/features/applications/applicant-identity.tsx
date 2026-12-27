import { MemberAvatar } from "../members/member-avatar";
import type { ApplicantRef } from "../../lib/api";

/**
 * An applicant's face and name, wherever a response, an event, or an audit entry
 * names one. `ApplicantRef` has carried `imageUrl` all along — the review screens
 * dropped it and rendered a name on its own, so the person you were deciding on
 * looked different here than they do everywhere else in the CMS.
 */
export function ApplicantIdentity({
  applicant,
  size = "sm",
  className
}: {
  applicant: ApplicantRef;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span className={className ?? "flex min-w-0 items-center gap-3"}>
      <MemberAvatar account={applicant} name={applicant.displayName} size={size} />
      <span className="min-w-0">
        <span className="block truncate font-medium text-foreground">{applicant.displayName}</span>
        {applicant.robloxUsername ? (
          <span className="block truncate text-xs text-muted-foreground">
            @{applicant.robloxUsername}
          </span>
        ) : null}
      </span>
    </span>
  );
}
