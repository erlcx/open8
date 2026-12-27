import { PartWindow } from "../board/part-window";
import { openInCallsWindow } from "../board/units-window";
import { LiveMap } from "./live-map";

/** The map by itself, for a second screen. */
export function MapWindow() {
  return (
    <PartWindow>
      <LiveMap onOpenCall={openInCallsWindow} />
    </PartWindow>
  );
}
