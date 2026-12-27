import {
  Ambulance,
  Car,
  ClipboardList,
  Flame,
  Gauge,
  History,
  LayoutDashboard,
  LayoutGrid,
  Map as MapIcon,
  Radio,
  Search,
  Shield,
  Siren,
  type LucideIcon
} from "lucide-react";

/** Serializable icon keys a layout may use (stored as `iconName`). */
const LAYOUT_ICONS: Record<string, LucideIcon> = {
  "layout-grid": LayoutGrid,
  "layout-dashboard": LayoutDashboard,
  radio: Radio,
  shield: Shield,
  search: Search,
  flame: Flame,
  history: History,
  map: MapIcon,
  siren: Siren,
  car: Car,
  ambulance: Ambulance,
  gauge: Gauge,
  "clipboard-list": ClipboardList
};

export function layoutIcon(name: string): LucideIcon {
  return LAYOUT_ICONS[name] ?? LayoutGrid;
}

/** The icon keys a user can pick from when naming a custom layout. */
export const layoutIconKeys = Object.keys(LAYOUT_ICONS);
