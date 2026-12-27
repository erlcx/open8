import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "@open8/ui";

import { usePendingMembers } from "../../lib/joining";
import { useMembers } from "../../lib/members";
import { useCommunityContext } from "../communities/community-layout";
import { isFormer } from "./member-status";

export type MembersView = "current" | "former" | "invited" | "characters";

/** The lists of people, beside each other: members, who left, who's invited, and who they play. */
export function MembersNav({ view }: { view: MembersView }) {
  const { viewer } = useCommunityContext();
  const members = useMembers({}, { enabled: viewer.canReadMembers });
  const pending = usePendingMembers({ enabled: viewer.canManageMembers });
  const former = members.data?.filter(({ status }) => isFormer(status)).length;

  return (
    <nav aria-label="Lists of people" className="flex gap-6 overflow-x-auto border-b border-border">
      {viewer.canReadMembers ? (
        <>
          <Entry to="/members" active={view === "current"} count={members.data && members.data.length - (former ?? 0)}>
            Current
          </Entry>
          <Entry to="/members?view=former" active={view === "former"} count={former}>
            Former
          </Entry>
        </>
      ) : null}
      {viewer.canManageMembers ? (
        <Entry to="/members?view=invited" active={view === "invited"} count={pending.data?.length}>
          Invited
        </Entry>
      ) : null}
      {viewer.canReadRecords ? (
        <Entry to="/characters" active={view === "characters"}>
          Characters
        </Entry>
      ) : null}
    </nav>
  );
}

function Entry({ to, active, count, children }: { to: string; active: boolean; count?: number; children: ReactNode }) {
  const link = useRef<HTMLAnchorElement>(null);
  // On a phone the list you're on can be past the edge.
  useEffect(() => {
    if (active) link.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);

  return (
    <Link
      ref={link}
      to={to}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex shrink-0 items-center gap-2 border-b-2 border-transparent px-1 pb-2.5 pt-1 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground focus-visible:underline",
        active && "border-primary text-foreground"
      )}
    >
      {children}
      {count === undefined ? null : <span className="font-normal text-muted-foreground">{count}</span>}
    </Link>
  );
}
