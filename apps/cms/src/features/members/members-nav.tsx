import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "@open8/ui";

import { usePendingMembers } from "../../lib/joining";
import { useMembers } from "../../lib/members";
import { useCommunityContext } from "../communities/community-layout";
import { isFormer } from "./member-status";

export type MembersView = "current" | "former" | "invited" | "characters" | "hours" | "leave" | "warnings";

/** Everything about the members, beside each other. People see the tabs their ranks let them use. */
export function MembersNav({ view }: { view: MembersView }) {
  const { viewer } = useCommunityContext();
  const members = useMembers({}, { enabled: viewer.canReadMembers });
  const pending = usePendingMembers({ enabled: viewer.canManageMembers });
  const former = members.data?.filter(({ status }) => isFormer(status)).length;

  return (
    <nav aria-label="Lists of people" className="flex gap-3 overflow-x-auto sm:gap-6 border-b border-border">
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
      {viewer.canManageActivity ? (
        <>
          <Entry to="/hours" active={view === "hours"}>
            Hours
          </Entry>
          <Entry to="/leave" active={view === "leave"}>
            Leave
          </Entry>
        </>
      ) : null}
      {viewer.canManageWarnings ? (
        <Entry to="/warnings" active={view === "warnings"}>
          Warnings
        </Entry>
      ) : null}
    </nav>
  );
}

function Entry({ to, active, count, children }: { to: string; active: boolean; count?: number; children: ReactNode }) {
  const link = useRef<HTMLAnchorElement>(null);
  // On a phone the tabs scroll sideways, and the open one can be out of sight.
  useEffect(() => {
    if (active) link.current?.scrollIntoView({ block: "nearest", inline: "center" });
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
