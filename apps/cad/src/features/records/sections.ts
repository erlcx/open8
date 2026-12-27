import type { CadModule } from "@open8/types";

import type { CadAccess } from "../../lib/api";
import { canUseModule } from "../../lib/modules";

export interface RecordSection {
  module: CadModule;
  path: string;
  label: string;
}

const sections: RecordSection[] = [
  { module: "civilians", path: "/records/characters", label: "Characters" },
  { module: "vehicles", path: "/records/vehicles", label: "Vehicles" },
  { module: "bolos", path: "/records/bolos", label: "BOLOs" },
  { module: "warrants", path: "/records/warrants", label: "Warrants" },
  { module: "citations", path: "/records/citations", label: "Citations" },
  { module: "arrests", path: "/records/arrests", label: "Arrests" },
  { module: "fire_ems", path: "/records/fire-reports", label: "Fire and EMS" }
];

/** The kinds of record the community keeps and this member may read. */
export function visibleSections(access: CadAccess): RecordSection[] {
  return sections.filter(({ module }) => canUseModule(access, module));
}
