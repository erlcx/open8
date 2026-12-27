import { useNavigate } from "react-router-dom";
import { Forbidden } from "@open8/ui";

import { canSeeBoard } from "../../lib/access";
import { PanicBar } from "../duty/panic-bar";
import { useCad } from "../shell/cad-context";
import { LiveMap } from "./live-map";

/** The game's map on the whole screen. A call on it opens on the board. */
export function MapPage() {
  const access = useCad();
  const navigate = useNavigate();
  if (!canSeeBoard(access)) {
    return <Forbidden description="None of your ranks can see calls and units." />;
  }
  return (
    <div className="flex h-full flex-col">
      <PanicBar />
      <div className="min-h-0 flex-1">
        <LiveMap onOpenCall={(path) => navigate(path)} />
      </div>
    </div>
  );
}
