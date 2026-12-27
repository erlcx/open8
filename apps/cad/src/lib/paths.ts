import type { LeoRecordType } from "./api";

/** The address of everything that can be linked to, relative to `/cad`. */
export const paths = {
  board: "/board",
  call: (callNumber: number) => `/board/${callNumber}`,
  /** A 911 from the game that isn't a call in the CAD yet. */
  incomingCall: (externalId: string) => `/board/911-${encodeURIComponent(externalId)}`,
  patrol: "/patrol",
  records: "/records",
  character: (id: string) => `/records/characters/${id}`,
  vehicle: (id: string) => `/records/vehicles/${id}`,
  bolo: (id: string) => `/records/bolos/${id}`,
  record: (type: LeoRecordType, id: string) => `/records/${type}s/${id}`,
  incident: (id: string) => `/records/fire-reports/${id}`,
  map: "/map",
  history: "/history",
  /** One part of the board by itself, for a second screen. */
  window: (part: "calls" | "units" | "map") => `/windows/${part}`
};

/**
 * Open a part of the board in a browser window of its own. The calls can start on one call,
 * given as the end of its address.
 */
export function openPart(part: "calls" | "units" | "map", call?: string) {
  const query = call ? `?call=${call}` : "";
  window.open(`/cad${paths.window(part)}${query}`, `open8-${part}`, "popup,width=900,height=700");
}
