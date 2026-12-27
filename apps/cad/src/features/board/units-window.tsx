import { openPart, paths } from "../../lib/paths";
import { useBoardCalls } from "./board-data";
import { PartWindow } from "./part-window";
import { UnitsList } from "./units-list";

/** A call picked on another part opens in the window that has the calls. */
export const openInCallsWindow = (path: string) => openPart("calls", path.slice(paths.board.length + 1));

/** The units by themselves. */
export function UnitsWindow() {
  return (
    <PartWindow>
      <Units />
    </PartWindow>
  );
}

function Units() {
  const { calls } = useBoardCalls();
  return <UnitsList calls={calls} onOpenCall={openInCallsWindow} alone />;
}
