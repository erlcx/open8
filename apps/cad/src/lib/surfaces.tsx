import type { ComponentType, ReactNode } from "react";
import {
  Flame,
  Hammer,
  History,
  LayoutDashboard,
  Map as MapIcon,
  PhoneCall,
  Radio,
  Siren
} from "lucide-react";
import { EmptyState } from "@openten8/ui";
import { cadModuleCatalog, type CadModule } from "@openten8/types";

import type { CadAccess, CadCapabilities } from "./api";
import { canUseModule, moduleDefinition } from "./modules";
import { OverviewSurface } from "../features/workspace/surfaces/overview-surface";
import { CiviliansSurface } from "../features/records/civilians-surface";
import { VehiclesSurface } from "../features/records/vehicles-surface";
import { BolosSurface } from "../features/records/bolos-surface";
import { MdtSurface } from "../features/records/mdt-surface";
import { makeRecordsSurface, recordTypeConfigs } from "../features/records/records-surface";
import { CallsSurface } from "../features/dispatch/calls-surface";
import { UnitsSurface } from "../features/dispatch/units-surface";
import { MyUnitSurface } from "../features/dispatch/my-unit-surface";
import { LiveMapSurface } from "../features/dispatch/live-map-surface";
import { IncomingCallsSurface } from "../features/dispatch/incoming-calls-surface";
import { IncidentsSurface } from "../features/fire-ems/incidents-surface";
import { HistorySurface } from "../features/history/history-surface";

/** The placements a panel may take in the workspace (minimize is always allowed). */
export type Presentation = "docked" | "floating" | "drawer" | "focused";

/** Props every panel surface receives. Live data is read via `useLiveState`. */
export interface SurfaceProps {
  access: CadAccess;
  /**
   * The registry key this instance is mounted under — a component registered
   * under several keys (calls, units) uses it to consume its own cross-panel
   * targets and address its sibling surfaces.
   */
  surfaceKey: string;
}

export interface SurfaceDefinition {
  /** Stable surface key (used by layouts and persistence). */
  key: string;
  title: string;
  icon: ReactNode;
  /**
   * The CAD module(s) that gate this surface — visible when *any* listed module
   * passes — or `null` for a surface every member with CAD access may see (e.g.
   * the overview). Module gating reuses the exact enabled-module ∩ capability
   * check as the rest of the CAD — no second layer. Several surfaces may share
   * one module (the `dispatch` module has four), and one surface may serve
   * several modules (units/calls serve `dispatch` and `fire_ems`).
   */
  modules: CadModule[] | null;
  /**
   * An extra per-surface capability check, for when several surfaces share one
   * module (the `dispatch` module's calls/911 surfaces need `cad.calls`, while its
   * units surface is fine for any dispatch role). Omitted ⇒ the module gate alone.
   */
  capability?: (caps: CadCapabilities) => boolean;
  /** Placements this surface supports, beyond the always-available minimize. */
  presentations: Presentation[];
  /** Default floating/focused size in px. */
  defaultSize: { width: number; height: number };
  component: ComponentType<SurfaceProps>;
}

const allPresentations: Presentation[] = ["docked", "floating", "drawer", "focused"];

/**
 * Anyone who works the shared dispatch/fire board — mirrors the units/calls API
 * read gate. Keeps pure records-readers (who pass the `fire_ems` module via
 * `cad.records.read`) off the board surfaces.
 */
const boardReadCapability = (caps: CadCapabilities) =>
  caps.canManageCalls || caps.canDispatch || caps.canManageUnits || caps.canManageFireEms;

/**
 * An honest placeholder surface for a module whose operational UI lands in a later
 * milestone. The shell, registry, gating, and live
 * transport are real; this panel shows a truthful "in progress" state — no fake
 * data. Built modules replace these entries with real panel surfaces.
 */
function makeInProgressSurface(label: string): ComponentType<SurfaceProps> {
  function InProgressSurface() {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <EmptyState
          icon={<Hammer aria-hidden />}
          title={`${label} is coming soon`}
          description="This panel's workspace is being built in an upcoming milestone. Its access gating and place in the workspace are already live."
        />
      </div>
    );
  }
  return InProgressSurface;
}

/**
 * The real, built panel surfaces. Each declares the module that gates it; the
 * `dispatch` module fans out into four surfaces (calls, units, live map, 911 tray)
 * composed by the Dispatch curated layout. Keys for the civilians/vehicles surfaces match their module key so the
 * existing MDT layout keeps referencing them.
 */
const builtSurfaces: SurfaceDefinition[] = [
  {
    key: "overview",
    title: "Overview",
    icon: <LayoutDashboard />,
    modules: null,
    presentations: ["docked", "focused"],
    defaultSize: { width: 640, height: 480 },
    component: OverviewSurface
  },
  {
    key: "civilians",
    title: "Civilian profiles",
    icon: moduleDefinition("civilians")?.icon,
    modules: ["civilians"],
    presentations: allPresentations,
    defaultSize: { width: 560, height: 460 },
    component: CiviliansSurface
  },
  {
    key: "vehicles",
    title: "Vehicle registry",
    icon: moduleDefinition("vehicles")?.icon,
    modules: ["vehicles"],
    presentations: allPresentations,
    defaultSize: { width: 560, height: 460 },
    component: VehiclesSurface
  },
  // Units and calls are one shared board: they serve the `dispatch` *and*
  // `fire_ems` modules (calls/units aren't department-typed), so the Fire/EMS
  // layout reuses these same surfaces — no duplicate fire panels.
  {
    key: "dispatch-calls",
    title: "Calls",
    icon: <PhoneCall />,
    modules: ["dispatch", "fire_ems"],
    // Board operators (incl. Fire/EMS) manage calls; a responder
    // (`cad.units.manage`) reads the open-call board and self-attaches — same
    // gate as the calls API.
    capability: boardReadCapability,
    presentations: allPresentations,
    defaultSize: { width: 600, height: 520 },
    component: CallsSurface
  },
  {
    key: "dispatch-units",
    title: "Units",
    icon: <Radio />,
    modules: ["dispatch", "fire_ems"],
    capability: boardReadCapability,
    presentations: allPresentations,
    defaultSize: { width: 520, height: 460 },
    component: UnitsSurface
  },
  // The responder's own unit console (go on/off duty, status hotkeys,
  // self-dispatch) — the home for anyone who can run a unit.
  {
    key: "my-unit",
    title: "My Unit",
    icon: <Radio />,
    modules: ["dispatch", "fire_ems"],
    capability: (caps) => caps.canManageUnits || caps.canManageFireEms,
    presentations: allPresentations,
    defaultSize: { width: 360, height: 340 },
    component: MyUnitSurface
  },
  {
    key: "dispatch-map",
    title: "Live map",
    icon: <MapIcon />,
    modules: ["dispatch", "fire_ems"],
    capability: boardReadCapability,
    presentations: allPresentations,
    defaultSize: { width: 720, height: 560 },
    component: LiveMapSurface
  },
  {
    key: "dispatch-911",
    title: "Incoming 911",
    icon: <Siren />,
    modules: ["dispatch", "fire_ems"],
    // Converting a 911 creates a call — operators only (same as the create-call API).
    capability: (caps) => caps.canManageCalls || caps.canDispatch || caps.canManageFireEms,
    presentations: allPresentations,
    defaultSize: { width: 420, height: 460 },
    component: IncomingCallsSurface
  },
  {
    key: "mdt",
    title: "MDT / Search",
    icon: moduleDefinition("mdt")?.icon,
    modules: ["mdt"],
    presentations: allPresentations,
    defaultSize: { width: 520, height: 560 },
    component: MdtSurface
  },
  {
    key: "bolos",
    title: "BOLOs",
    icon: moduleDefinition("bolos")?.icon,
    modules: ["bolos"],
    presentations: allPresentations,
    defaultSize: { width: 480, height: 480 },
    component: BolosSurface
  },
  {
    key: "warrants",
    title: "Warrants",
    icon: moduleDefinition("warrants")?.icon,
    modules: ["warrants"],
    presentations: allPresentations,
    defaultSize: { width: 560, height: 480 },
    component: makeRecordsSurface(recordTypeConfigs.warrants)
  },
  {
    key: "citations",
    title: "Citations",
    icon: moduleDefinition("citations")?.icon,
    modules: ["citations"],
    presentations: allPresentations,
    defaultSize: { width: 560, height: 480 },
    component: makeRecordsSurface(recordTypeConfigs.citations)
  },
  {
    key: "arrests",
    title: "Arrest records",
    icon: moduleDefinition("arrests")?.icon,
    modules: ["arrests"],
    presentations: allPresentations,
    defaultSize: { width: 560, height: 480 },
    component: makeRecordsSurface(recordTypeConfigs.arrests)
  },
  // Fire/EMS. Incident reports are the Fire/EMS-specific surface; the Fire/EMS
  // layout composes it with the shared units/calls board above.
  {
    key: "fire-incidents",
    title: "Incident reports",
    icon: <Flame />,
    modules: ["fire_ems"],
    presentations: allPresentations,
    defaultSize: { width: 600, height: 520 },
    component: IncidentsSurface
  },
  // CAD history: a read view over closed/inactive entities, gated by any CAD read
  // capability (no dedicated module — `modules: null` + a capability check).
  {
    key: "history",
    title: "CAD history",
    icon: <History />,
    modules: null,
    capability: (caps) =>
      caps.canReadRecords ||
      caps.canDispatch ||
      caps.canManageCalls ||
      caps.canManageUnits ||
      caps.canManageFireEms,
    presentations: allPresentations,
    defaultSize: { width: 560, height: 560 },
    component: HistorySurface
  }
];

/** Modules that already have at least one real surface (no placeholder for these). */
const modulesWithRealSurface = new Set(builtSurfaces.flatMap((surface) => surface.modules ?? []));

/** An honest in-progress placeholder per module that has no built surface yet. */
const placeholderSurfaces: SurfaceDefinition[] = cadModuleCatalog
  .filter((module) => !modulesWithRealSurface.has(module.key))
  .map((module) => ({
    key: module.key,
    title: module.label,
    icon: moduleDefinition(module.key)?.icon,
    modules: [module.key],
    presentations: allPresentations,
    defaultSize: { width: 560, height: 460 },
    component: makeInProgressSurface(module.label)
  }));

/**
 * The panel/surface registry: surface key → component, default size, allowed
 * presentations, and the capability + enabled-module that gate it. Consumer
 * surfaces register in {@link builtSurfaces}; modules without one ship an honest
 * in-progress panel.
 */
export const surfaceRegistry: SurfaceDefinition[] = [...builtSurfaces, ...placeholderSurfaces];

const surfacesByKey = new Map(surfaceRegistry.map((surface) => [surface.key, surface]));

export function getSurface(key: string): SurfaceDefinition | undefined {
  return surfacesByKey.get(key);
}

/** Whether the member may see a surface: enabled module ∩ capability (no second layer). */
export function canSeeSurface(access: CadAccess, surface: SurfaceDefinition): boolean {
  if (surface.modules !== null && !surface.modules.some((module) => canUseModule(access, module))) {
    return false;
  }
  if (surface.capability && !surface.capability(access.capabilities)) return false;
  return true;
}
