import { useNavigate, useSearchParams } from "react-router-dom";

import { paths } from "../../lib/paths";
import { parseSelection, useBoardCalls } from "./board-data";
import { SelectedPanel, type Go } from "./board-page";
import { BackLink } from "./call-panel";
import { CallsList } from "./calls-list";
import { PartWindow } from "./part-window";

/** `/board/12` stays in this window as `?call=12`. */
const here = (path: string) => {
  const call = path.slice(paths.board.length + 1);
  return paths.window("calls") + (call ? `?call=${call}` : "");
};

/** The calls by themselves. A call opens in their place. */
export function CallsWindow() {
  return (
    <PartWindow>
      <Calls />
    </PartWindow>
  );
}

function Calls() {
  const [search] = useSearchParams();
  const selection = parseSelection(search.get("call") ?? undefined);
  const navigate = useNavigate();
  const board = useBoardCalls();
  const go: Go = (path, options) => void navigate(here(path), options);

  return selection ? (
    <SelectedPanel
      board={board}
      selection={selection}
      go={go}
      back={<BackLink to={here(paths.board)}>Calls</BackLink>}
    />
  ) : (
    <CallsList board={board} selection={null} to={here} onSelect={go} alone />
  );
}
