import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "@open8/ui";

import { useCommunityContext } from "../features/communities/community-layout";

/** A member's name, linked to their profile for people who may open it. */
export function MemberLink({
  slug,
  className,
  children
}: {
  slug: string;
  className?: string;
  children: ReactNode;
}) {
  const { viewer } = useCommunityContext();
  if (!viewer.canReadMembers) return <span className={className}>{children}</span>;
  return (
    <Link to={`/members/${slug}`} className={cn("hover:underline", className)}>
      {children}
    </Link>
  );
}
