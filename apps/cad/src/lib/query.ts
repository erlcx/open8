import { useQuery, type QueryClient } from "@tanstack/react-query";
import type { PanicAlert } from "@open8/types";

import { api } from "./api";

/**
 * The two board datasets the CAD websocket writes straight into the cache
 * (`applyDispatchSnapshot`): the units board and the open-calls board.
 *
 * Both are **push-fed**, so the socket must be the only thing that replaces them.
 * A shorter `staleTime` on any single observer lets an HTTP refetch resolve
 * *after* a newer socket snapshot and roll the board back, so the policy lives
 * here — one value, one place — instead of at each call site. Mutations refresh
 * them explicitly through {@link invalidateUnits} / {@link invalidateCalls}.
 */
export const REALTIME_STALE_TIME = Infinity;

export const cadKeys = {
  units: () => ["cad", "units"] as const,
  calls: () => ["cad", "calls"] as const,
  panics: () => ["cad", "panics"] as const,
  openCalls: () => ["cad", "calls", "open"] as const,
  callsByStatus: (status: string) =>
    ["cad", "calls", "status", status] as const,
  call: (callId: string) => ["cad", "call", callId] as const,
  activity: () => ["cad", "activity"] as const
};

/** The shared units-board query (websocket-fed — see {@link REALTIME_STALE_TIME}). */
export function unitsQuery() {
  return {
    queryKey: cadKeys.units(),
    queryFn: () => api.listUnits(),
    staleTime: REALTIME_STALE_TIME
  };
}

/** The shared open-calls query (websocket-fed — see {@link REALTIME_STALE_TIME}). */
export function openCallsQuery() {
  return {
    queryKey: cadKeys.openCalls(),
    queryFn: () => api.listCalls(),
    staleTime: REALTIME_STALE_TIME
  };
}

/** Everyone calling for help. Only the websocket and the bootstrap fill this in. */
export function usePanics(): PanicAlert[] {
  return useQuery<PanicAlert[]>({
    queryKey: cadKeys.panics(),
    queryFn: async () => (await api.getCadBootstrap()).dispatch?.panics ?? [],
    staleTime: REALTIME_STALE_TIME
  }).data ?? [];
}

export function invalidateUnits(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: cadKeys.units() });
}

/** Every call list (the open board and any status-filtered view). */
export function invalidateCalls(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: cadKeys.calls() });
}

export function invalidateCall(queryClient: QueryClient, callId: string): void {
  void queryClient.invalidateQueries({ queryKey: cadKeys.call(callId) });
}

/** The audit-backed activity feeds (every entity — the feed is keyed under this prefix). */
export function invalidateActivity(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: cadKeys.activity() });
}

/** BOLO lists and details, and the records and search results that point at them. */
export function invalidateBolos(queryClient: QueryClient): void {
  for (const key of ["bolo", "bolos", "civilian", "vehicle", "search", "activity"]) {
    void queryClient.invalidateQueries({ queryKey: ["cad", key] });
  }
}

/**
 * Everything a unit or call mutation can move: the units board, the call lists,
 * and the audit trail those actions write. The websocket normally pushes the new
 * snapshot, but it is a best-effort transport — a dropped socket must not leave
 * the board (and the actions offered on it) showing the pre-mutation state.
 */
export function invalidateDispatch(queryClient: QueryClient): void {
  invalidateUnits(queryClient);
  invalidateCalls(queryClient);
  invalidateActivity(queryClient);
}
