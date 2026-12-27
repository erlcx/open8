import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { CadLists, CadOption, CadOptionColor } from "@open8/types";

import type { CadAccess } from "./api";

/** One of the lists admins edit in the CMS, ready to look things up in. */
export interface OptionList {
  /** Entries people can pick, in the admin's order. */
  offered: CadOption[];
  /** `offered`, plus the entry with this key when it was since removed. */
  offeredWith: (key: string | undefined) => CadOption[];
  /** Name and colour for a stored key, including entries that were since removed. */
  get: (key: string) => CadOption;
  /** Place in the admin's order; removed entries come last. */
  position: (key: string) => number;
}

function optionList(options: CadOption[]): OptionList {
  const positions = new Map(options.map((option, index) => [option.key, index]));
  return {
    offered: options.filter((option) => !option.removed),
    offeredWith: (key) => options.filter((option) => !option.removed || option.key === key),
    get: (key) => options[positions.get(key) ?? -1] ?? { key, label: key, color: "neutral" },
    position: (key) => positions.get(key) ?? options.length
  };
}

type CadOptions = Record<keyof CadLists, OptionList>;

const CadOptionsContext = createContext<CadOptions | null>(null);

export function CadOptionsProvider({ access, children }: { access: CadAccess; children: ReactNode }) {
  const { unitStatuses, callPriorities, incidentTypes } = access;
  const value = useMemo(
    () => ({
      unitStatuses: optionList(unitStatuses),
      callPriorities: optionList(callPriorities),
      incidentTypes: optionList(incidentTypes)
    }),
    [unitStatuses, callPriorities, incidentTypes]
  );
  return <CadOptionsContext.Provider value={value}>{children}</CadOptionsContext.Provider>;
}

function useCadOptions(): CadOptions {
  const value = useContext(CadOptionsContext);
  if (!value) throw new Error("useCadOptions must be used inside CadOptionsProvider");
  return value;
}

export interface UnitStatuses extends OptionList {
  /** What a unit can be set to. Going off duty is its own action. */
  settable: CadOption[];
}

export function useUnitStatuses(): UnitStatuses {
  const { unitStatuses } = useCadOptions();
  return useMemo(
    () => ({
      ...unitStatuses,
      settable: unitStatuses.offered.filter((status) => status.key !== "off_duty")
    }),
    [unitStatuses]
  );
}

/** Most urgent first. */
export const useCallPriorities = () => useCadOptions().callPriorities;

export const useIncidentTypes = () => useCadOptions().incidentTypes;

/** The colour itself, for dots and map markers. */
export const optionFill: Record<CadOptionColor, string> = {
  neutral: "bg-muted-foreground",
  primary: "bg-primary",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive-solid"
};

/** The same colours as a filled block with readable text on it. */
export const optionSolid: Record<CadOptionColor, string> = {
  neutral: "bg-muted-foreground text-background",
  primary: "bg-primary text-primary-foreground",
  info: "bg-info text-info-foreground",
  success: "bg-success text-success-foreground",
  warning: "bg-warning text-warning-foreground",
  destructive: "bg-destructive-solid text-destructive-foreground"
};
