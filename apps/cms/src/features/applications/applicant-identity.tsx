import { MemberAvatar } from "../members/member-avatar";
import type { ApplicantRef } from "../../lib/api";

/** Who applied: picture, name and Roblox username. */
export function ApplicantIdentity({
  applicant
}: {
  applicant: ApplicantRef;
}) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <MemberAvatar account={applicant} name={applicant.displayName} />
      <span className="min-w-0 whitespace-nowrap leading-[18px]">
        <span className="block font-semibold group-hover:underline">{applicant.displayName}</span>
        {applicant.robloxUsername ? (
          <span className="block text-[13px] text-muted-foreground">{applicant.robloxUsername}</span>
        ) : null}
      </span>
    </span>
  );
}
