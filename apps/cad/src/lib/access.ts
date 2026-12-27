import type { CadAccess } from "./api";
import { canUseModule } from "./modules";

/** Units and calls: one board, shared by dispatch and Fire/EMS. */
export function canSeeBoard({ capabilities: c, modules }: CadAccess): boolean {
  return (
    (modules.dispatch || modules.fire_ems) &&
    (c.canDispatch || c.canManageCalls || c.canManageFireEms || c.canManageUnits)
  );
}

/** Create, close and cancel calls, and send any unit to them. */
export function canRunBoard(access: CadAccess): boolean {
  const c = access.capabilities;
  return canSeeBoard(access) && (c.canDispatch || c.canManageCalls || c.canManageFireEms);
}

/** Go on duty as a unit. */
export function canGoOnDuty(access: CadAccess): boolean {
  const c = access.capabilities;
  return canSeeBoard(access) && (c.canManageUnits || c.canManageFireEms);
}

/** Start a call as your own unit. */
export function canStartOwnCall(access: CadAccess): boolean {
  return canGoOnDuty(access) && (canRunBoard(access) || access.capabilities.canSelfDispatch);
}

export function canSeeRecords(access: CadAccess): boolean {
  return (
    ["mdt", "civilians", "vehicles", "bolos", "warrants", "citations", "arrests", "fire_ems"] as const
  ).some((module) => canUseModule(access, module));
}

export function canSeeHistory(access: CadAccess): boolean {
  return access.capabilities.canReadRecords || canSeeBoard(access);
}

/** Whoever isn't here to run the board starts on their own unit. */
export function homePath(access: CadAccess): string | null {
  const c = access.capabilities;
  if (canSeeBoard(access) && (c.canDispatch || c.canManageCalls)) return "/board";
  if (canGoOnDuty(access)) return "/patrol";
  if (canSeeRecords(access)) return "/records";
  return canSeeHistory(access) ? "/history" : null;
}
