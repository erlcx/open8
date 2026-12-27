import type { ReactNode } from "react";
import {
  Car,
  Contact,
  Fingerprint,
  Flame,
  Gavel,
  Radio,
  ReceiptText,
  Search,
  Siren
} from "lucide-react";
import { cadModuleCatalog, type CadModule, type CadModuleDefinition } from "@openten8/types";

import type { CadAccess, CadCapabilities } from "./api";

const moduleIcons: Record<CadModule, ReactNode> = {
  civilians: <Contact />,
  vehicles: <Car />,
  dispatch: <Radio />,
  bolos: <Siren />,
  warrants: <Gavel />,
  citations: <ReceiptText />,
  arrests: <Fingerprint />,
  mdt: <Search />,
  fire_ems: <Flame />
};

/**
 * Whether the member holds a capability that lets them open a module's tool.
 * A module appears in the CAD only when it's both enabled for the community AND
 * the member has a matching capability (see {@link visibleModules}).
 */
const moduleCapability: Record<CadModule, (caps: CadCapabilities) => boolean> = {
  civilians: (c) => c.canManageCivilians || c.canReadRecords,
  vehicles: (c) => c.canManageVehicles || c.canReadRecords,
  dispatch: (c) => c.canDispatch || c.canManageUnits || c.canManageCalls || c.canManageFireEms,
  bolos: (c) => c.canManageBolos || c.canReadRecords,
  warrants: (c) => c.canManageWarrants || c.canReadRecords,
  citations: (c) => c.canManageCitations || c.canReadRecords,
  arrests: (c) => c.canManageArrests || c.canReadRecords,
  mdt: (c) => c.canReadRecords,
  fire_ems: (c) => c.canManageFireEms || c.canReadRecords
};

export interface CadModuleNav extends CadModuleDefinition {
  icon: ReactNode;
}

export function moduleDefinition(key: string): CadModuleNav | undefined {
  const def = cadModuleCatalog.find((module) => module.key === key);
  return def ? { ...def, icon: moduleIcons[def.key] } : undefined;
}

/** The modules the member can actually use: enabled for the community and permitted. */
export function visibleModules(access: CadAccess): CadModuleNav[] {
  return cadModuleCatalog
    .filter((module) => access.modules[module.key] && moduleCapability[module.key](access.capabilities))
    .map((module) => ({ ...module, icon: moduleIcons[module.key] }));
}

/** Whether the member may open a specific module (enabled + permitted). */
export function canUseModule(access: CadAccess, key: CadModule): boolean {
  return access.modules[key] && moduleCapability[key](access.capabilities);
}
