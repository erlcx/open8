import { Link, useLocation } from "react-router-dom";
import {
  Activity,
  BadgeCheck,
  Bell,
  Building2,
  Contact,
  Database,
  FileText,
  Gamepad2,
  History,
  IdCard,
  Images,
  LayoutDashboard,
  MessageSquare,
  MonitorCog,
  ScrollText,
  Settings,
  ShieldCheck,
  Users
} from "lucide-react";
import { SideNav, SideNavItem, SideNavSection } from "@open8/ui";

import type { CommunityRecord, CommunityViewer } from "../lib/api";

interface NavEntry {
  label: string;
  to: string;
  icon: React.ReactNode;
  /** Match the path exactly (used for the index/overview link). */
  end?: boolean;
  /** When omitted, the item is visible to every member who can access the community. */
  show?: (viewer: CommunityViewer, community: CommunityRecord) => boolean;
}

interface CommunityNavProps {
  community: CommunityRecord;
  viewer: CommunityViewer;
}

export function CommunityNav({ community, viewer }: CommunityNavProps) {
  const { pathname } = useLocation();

  const sections: { label?: string; items: NavEntry[] }[] = [
    {
      items: [{ label: "Overview", to: "/", icon: <LayoutDashboard />, end: true }]
    },
    {
      label: "People",
      items: [
        { label: "Members", to: "/members", icon: <Users />, show: (v) => v.canReadMembers },
        { label: "Departments", to: "/departments", icon: <Building2 />, show: (v) => v.canReadDepartments },
        { label: "Community ranks", to: "/ranks", icon: <ShieldCheck />, show: (v) => v.canManageRanks },
        { label: "Applications", to: "/applications", icon: <FileText />, show: (v) => v.canReadApplications }
      ]
    },
    {
      label: "Records",
      items: [
        // Civilians is member-facing: every member manages their own characters.
        { label: "Civilians", to: "/civilians", icon: <Contact /> },
        { label: "License types", to: "/records/license-types", icon: <BadgeCheck />, show: (v) => v.canReadSchemas },
        { label: "Record schemas", to: "/records/schemas", icon: <IdCard />, show: (v) => v.canReadSchemas },
        { label: "Datasets", to: "/records/datasets", icon: <Database />, show: (v) => v.canReadDatasets }
      ]
    },
    {
      label: "Content",
      items: [
        // Documents and announcements resolve per-item visibility server-side, so
        // every member sees the area; the list shows only what's shared with them.
        { label: "Documents", to: "/documents", icon: <ScrollText /> },
        { label: "Announcements", to: "/announcements", icon: <Bell /> }
      ]
    },
    {
      label: "Administration",
      items: [
        { label: "Audit log", to: "/audit", icon: <History />, show: (v) => v.canReadAudit },
        { label: "Media library", to: "/media", icon: <Images />, show: (v) => v.canManageMedia },
        { label: "CAD modules", to: "/cad", icon: <MonitorCog />, show: (v, c) => c.cadEnabled && v.canManageCadSettings },
        { label: "Game integration", to: "/integrations", icon: <Gamepad2 />, show: (v, c) => c.cadEnabled && v.canManageIntegrations },
        { label: "Discord", to: "/discord", icon: <MessageSquare />, show: (v) => v.canManageDiscord },
        { label: "Status", to: "/status", icon: <Activity />, show: (v) => v.canUpdate },
        { label: "Settings", to: "/settings", icon: <Settings />, show: (v) => v.canUpdate }
      ]
    }
  ];

  function isActive(entry: NavEntry) {
    return entry.end ? pathname === entry.to : pathname.startsWith(entry.to);
  }

  const visibleSections = sections
    .map((section) => ({
      ...section,
      items: section.items.filter((entry) => !entry.show || entry.show(viewer, community))
    }))
    .filter((section) => section.items.length > 0);

  return (
    <SideNav className="w-full overflow-y-auto md:w-56">
      {visibleSections.map((section, i) => (
        <SideNavSection key={section.label ?? i} label={section.label}>
          {section.items.map((entry) => (
            // Tight enough beside the page for the last entry to fit a laptop's screen.
            <SideNavItem
              key={entry.to}
              asChild
              active={isActive(entry)}
              icon={entry.icon}
              className="md:py-1.5"
            >
              <Link to={entry.to}>{entry.label}</Link>
            </SideNavItem>
          ))}
        </SideNavSection>
      ))}
    </SideNav>
  );
}
