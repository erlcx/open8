import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { IncomingCall, LivePlayer } from "@open8/types";

import { api, type Call, type UnitSummary } from "../../lib/api";
import { useCallPriorities, useUnitStatuses } from "../../lib/cad-options";
import { paths } from "../../lib/paths";
import { cadKeys, openCallsQuery, unitsQuery, usePanics } from "../../lib/query";
import { useLiveState } from "../live/live-state";

/** What is picked on the board: a call by its number, or a 911 by the game's id for it. */
export type Selection = { callNumber: number } | { incomingId: string } | { unknown: true } | null;

/** The address of what is picked. */
export function selectionPath(selection: Selection): string | null {
  if (!selection || "unknown" in selection) return null;
  return "callNumber" in selection
    ? paths.call(selection.callNumber)
    : paths.incomingCall(selection.incomingId);
}

/** Read the address: `/board/12`, or `/board/911-<id>`. */
export function parseSelection(param: string | undefined): Selection {
  if (!param) return null;
  if (param.startsWith("911-")) return { incomingId: param.slice(4) };
  return /^\d{1,9}$/.test(param) ? { callNumber: Number(param) } : { unknown: true };
}

export const isWaiting = (call: Call) => call.units.length === 0;
export const isOpenCall = (call: { status: string }) =>
  call.status !== "resolved" && call.status !== "cancelled";

/** The open calls as the board shows them: most urgent first, then the oldest. */
export function useBoardCalls() {
  const query = useQuery(openCallsQuery());
  const priorities = useCallPriorities();
  const { incoming, checking } = useIncomingCalls(query.data);

  const calls = useMemo(
    () =>
      [...(query.data ?? [])].sort(
        (a, b) =>
          priorities.position(a.priority) - priorities.position(b.priority) ||
          a.createdAt.localeCompare(b.createdAt)
      ),
    [query.data, priorities]
  );

  return {
    query,
    calls,
    waiting: calls.filter(isWaiting),
    active: calls.filter((call) => !isWaiting(call)),
    incoming,
    /** The 911 list isn't complete yet. */
    checkingIncoming: checking || query.isPending
  };
}

export type BoardCalls = ReturnType<typeof useBoardCalls>;

/**
 * 911 calls made in the game that nobody has put in the CAD. The game keeps reporting one
 * after its call here was closed, so closed calls are checked too, whenever an id shows up
 * that no open call has.
 */
function useIncomingCalls(open: Call[] | undefined) {
  const { state } = useLiveState();
  const inGame = state?.online ? state.incomingCalls : [];
  const openRefs = new Set(open?.map((call) => call.externalRef));
  const unmatched = open ? inGame.filter((call) => !openRefs.has(call.externalId)) : [];

  const ids = unmatched.map((call) => call.externalId).sort();
  const closed = useQuery({
    queryKey: [...cadKeys.calls(), "closed-911", ids.join()],
    queryFn: async () => {
      const ended = await Promise.all([api.listCalls("resolved"), api.listCalls("cancelled")]);
      const refs = new Set(ended.flat().map((call) => call.externalRef));
      return { checked: ids, added: ids.filter((id) => refs.has(id)) };
    },
    enabled: ids.length > 0,
    staleTime: Infinity,
    placeholderData: (previous) => previous
  });

  const incoming = unmatched
    .filter(({ externalId }) =>
      // A failed check shouldn't hide an emergency.
      closed.isError
        ? true
        : closed.data?.checked.includes(externalId) && !closed.data.added.includes(externalId)
    )
    .sort(
      (a, b) =>
        Number(Boolean(a.clearedAt)) - Number(Boolean(b.clearedAt)) ||
        a.startedAt.localeCompare(b.startedAt)
    );
  return { incoming, checking: ids.length > 0 && closed.isFetching };
}

/**
 * Where a 911 was made, from what the game knew at that moment. It often leaves out the
 * coordinates but still names the place; the postal only comes with the caller.
 */
export function incomingPlace(call: IncomingCall): { location: string | null; postal: string | null } {
  const place = call.callerPlace;
  return {
    location:
      call.positionDescriptor?.trim() ||
      [place?.building, place?.street].filter(Boolean).join(" ") ||
      null,
    postal: place?.postal ?? null
  };
}

export function incomingCaller(call: IncomingCall, players: LivePlayer[]): string | null {
  if (!call.callerRobloxId) return null;
  return players.find((player) => player.robloxId === call.callerRobloxId)?.name ?? null;
}

const SHORT_TITLE = 60;

/** The CAD call a 911 becomes. A short message is its own title. */
export function incomingAsCall(call: IncomingCall, caller: string | null) {
  const message = call.description.trim();
  const short = message.length > 0 && message.length <= SHORT_TITLE;
  return {
    type: short ? message : "911 call",
    description: [
      short ? null : message,
      caller || call.team
        ? ["911 call", call.team && `for ${call.team}`, caller && `from ${caller}`].filter(Boolean).join(" ")
        : null
    ]
      .filter(Boolean)
      .join("\n"),
    ...incomingPlace(call),
    externalRef: call.externalId
  };
}

export interface BoardUnit extends UnitSummary {
  /** When they called for help, while that's still open. */
  panicSince: string | null;
}

/** Who is on duty, by whether they can be sent somewhere. */
export function useBoardUnits() {
  const query = useQuery(unitsQuery());
  const statuses = useUnitStatuses();
  const panics = usePanics();

  const groups = useMemo(() => {
    const alarm = (unit: BoardUnit) =>
      Number(statuses.get(unit.status).color === "destructive");
    const units = (query.data ?? [])
      .map((unit): BoardUnit => {
        const panic = panics.find((entry) => entry.membershipId === unit.membershipId);
        return { ...unit, panicSince: panic?.raisedAt ?? null };
      })
      .sort(
        (a, b) =>
          alarm(b) - alarm(a) ||
          statuses.position(a.status) - statuses.position(b.status) ||
          unitName(a).localeCompare(unitName(b), undefined, { numeric: true })
      );
    // Someone calling for help comes first, and can't be sent anywhere.
    const place = (unit: BoardUnit) => {
      if (unit.panicSince) return "panic";
      if (unit.assignedCallId) return "call";
      return unit.status === "available" ? "free" : "other";
    };
    return [
      { key: "panic", label: "Panic" },
      { key: "free", label: statuses.get("available").label },
      { key: "call", label: "On a call" },
      { key: "other", label: "Not on a call" }
    ].map((group) => ({ ...group, units: units.filter((unit) => place(unit) === group.key) }));
  }, [query.data, statuses, panics]);

  const free = groups.find((group) => group.key === "free")?.units.length ?? 0;
  return { query, groups, free, total: query.data?.length ?? 0 };
}

export const unitName = (unit: { callsign: string | null; memberName: string }) =>
  unit.callsign ?? unit.memberName;

/** Something about the board remembered in this browser. */
export function useRemembered<T>(name: string, initial: T): [T, (value: T) => void] {
  const key = `open8.cad.${name}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored === null ? initial : (JSON.parse(stored) as T);
    } catch {
      return initial;
    }
  });
  const change = (next: T) => {
    setValue(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Private windows may refuse. It still counts until the page closes.
    }
  };
  return [value, change];
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}
