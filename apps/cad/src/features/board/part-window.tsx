import type { ReactNode } from "react";
import { Forbidden } from "@open8/ui";

import { canSeeBoard } from "../../lib/access";
import { PanicBar } from "../duty/panic-bar";
import { LiveStatusIndicator } from "../live/live-status";
import { useCad } from "../shell/cad-context";

/** One part of the board on a second screen. It has no top bar, so it says itself when it's out of date. */
export function PartWindow({ children }: { children: ReactNode }) {
  const access = useCad();
  if (!canSeeBoard(access)) {
    return <Forbidden description="None of your ranks can see calls and units." />;
  }
  return (
    <div className="flex h-full flex-col">
      <PanicBar />
      <div className="flex shrink-0 justify-end gap-4 bg-card px-6 py-2 empty:hidden">
        <LiveStatusIndicator />
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
