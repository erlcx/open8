import type { CommunityRecord, CommunityViewer } from "../../lib/api";

export interface SettingsSection {
  label: string;
  to: string;
  show: (viewer: CommunityViewer, community: CommunityRecord) => boolean;
}

/** Every page under Settings, in order. People see the ones their ranks let them use. */
const SECTIONS: { label?: string; items: SettingsSection[] }[] = [
  {
    items: [
      { label: "Community", to: "/settings/community", show: (v) => v.canUpdate },
      { label: "Joining", to: "/settings/joining", show: (v) => v.canUpdate },
      {
        label: "Connections",
        to: "/settings/connections",
        show: (v) => v.canUpdate || v.canManageDiscord || v.canManageIntegrations
      },
      { label: "Images", to: "/settings/images", show: (v) => v.canManageMedia },
      { label: "Activity log", to: "/settings/activity", show: (v) => v.canReadAudit }
    ]
  },
  {
    label: "CAD",
    items: [
      { label: "Features", to: "/settings/cad", show: (v, c) => c.cadEnabled && v.canManageCadSettings },
      { label: "Penal code and lists", to: "/settings/lists", show: (v) => v.canReadDatasets },
      { label: "Record forms", to: "/settings/record-forms", show: (v) => v.canReadSchemas },
      { label: "Licenses", to: "/settings/licenses", show: (v) => v.canReadSchemas }
    ]
  }
];

export function visibleSections(viewer: CommunityViewer, community: CommunityRecord) {
  return SECTIONS.map(({ label, items }) => ({
    label,
    items: items.filter((item) => item.show(viewer, community))
  })).filter(({ items }) => items.length > 0);
}
