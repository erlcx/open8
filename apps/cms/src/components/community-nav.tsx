import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Bell, Building2, Contact, FileText, Home, ScrollText, Settings, Users } from "lucide-react";
import { SideNav, SideNavItem, SideNavSection } from "@open8/ui";

import { visibleSections } from "../features/settings/sections";
import type { CommunityRecord, CommunityViewer } from "../lib/api";
import { useHome } from "../lib/home";

interface NavEntry {
  label: string;
  to: string;
  icon: ReactNode;
  /** Other paths that belong to this entry. */
  covers?: string[];
  show?: boolean;
  badge?: number;
}

interface CommunityNavProps {
  community: CommunityRecord;
  viewer: CommunityViewer;
}

/** The first of the Members tabs this person may open. */
function membersEntry(viewer: CommunityViewer) {
  if (viewer.canReadMembers) return "/members";
  if (viewer.canManageActivity) return "/hours";
  return viewer.canManageWarnings ? "/warnings" : "/characters";
}

export function CommunityNav({ community, viewer }: CommunityNavProps) {
  const { pathname } = useLocation();
  const waiting = useHome().data?.applicationsWaiting;

  const entries: NavEntry[] = [
    { label: "Home", to: "/", icon: <Home />, covers: ["/standing"] },
    {
      label: "Members",
      to: membersEntry(viewer),
      icon: <Users />,
      covers: [
        "/members",
        "/add-members",
        "/hours",
        "/leave",
        "/warnings",
        ...(viewer.canReadRecords ? ["/characters"] : [])
      ],
      show:
        viewer.canReadMembers ||
        viewer.canManageActivity ||
        viewer.canManageWarnings ||
        viewer.canReadRecords
    },
    // Staff who can read everyone's characters find them beside the members instead.
    { label: "My characters", to: "/characters", icon: <Contact />, show: !viewer.canReadRecords },
    {
      label: "Departments",
      to: "/departments",
      icon: <Building2 />,
      covers: ["/ranks"],
      show: viewer.canSeeDepartments || viewer.canManageRanks
    },
    {
      label: "Applications",
      to: "/applications",
      icon: <FileText />,
      show: viewer.canReadApplications,
      badge: waiting || undefined
    },
    // Everyone sees these two; the lists only show what's shared with them.
    { label: "Documents", to: "/documents", icon: <ScrollText /> },
    { label: "Announcements", to: "/announcements", icon: <Bell /> }
  ];
  const settings: NavEntry = { label: "Settings", to: "/settings", icon: <Settings /> };

  function item({ to, icon, label, covers = [], badge }: NavEntry) {
    const active = [to, ...covers].some((path) =>
      path === "/" ? pathname === "/" : pathname.startsWith(path)
    );
    return (
      <SideNavItem key={to} asChild active={active} icon={icon} badge={badge}>
        <Link to={to}>{label}</Link>
      </SideNavItem>
    );
  }

  return (
    <SideNav className="min-h-0 w-full flex-1 overflow-y-auto md:w-56">
      <SideNavSection>{entries.filter(({ show = true }) => show).map(item)}</SideNavSection>
      {visibleSections(viewer, community).length > 0 ? (
        <SideNavSection className="mt-3">{item(settings)}</SideNavSection>
      ) : null}
    </SideNav>
  );
}
