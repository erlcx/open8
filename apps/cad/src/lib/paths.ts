import type { LeoRecordType } from "./api";

/** The address of everything that can be linked to, relative to `/cad`. */
export const paths = {
  board: "/board",
  call: (callNumber: number) => `/board/${callNumber}`,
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

/** Open a part of the board in a browser window of its own. */
export function openPart(part: "calls" | "units" | "map") {
  window.open(`/cad${paths.window(part)}`, `open8-${part}`, "popup,width=900,height=700");
}
