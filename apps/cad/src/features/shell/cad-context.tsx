import { createContext, useContext } from "react";

import type { CadAccess } from "../../lib/api";

const CadContext = createContext<CadAccess | null>(null);
export const CadProvider = CadContext.Provider;

/** What this member may do in the CAD, and how the community has set it up. */
export function useCad(): CadAccess {
  const access = useContext(CadContext);
  if (!access) throw new Error("useCad must be used inside the CAD layout");
  return access;
}
