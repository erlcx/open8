import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Button, Forbidden, LoadingState, SegmentedControl, SegmentedControlItem } from "@open8/ui";

import { canSeeBoard } from "../../lib/access";
import type { CallRow } from "../../lib/api";
import { openPart, paths } from "../../lib/paths";
import { SectionEmpty } from "../../components/section";
import { PanicBar } from "../duty/panic-bar";
import { useLiveState } from "../live/live-state";
import { LiveMap, useHasMap } from "../map/live-map";
import { useCad } from "../shell/cad-context";
import {
  parseSelection,
  selectionPath,
  useBoardCalls,
  useMediaQuery,
  useRemembered,
  type BoardCalls,
  type Selection
} from "./board-data";
import { BackLink, CallPanel, PanelFrame } from "./call-panel";
import { CallsList } from "./calls-list";
import { Divider } from "./divider";
import { IncomingPanel } from "./incoming-panel";
import { UnitsList } from "./units-list";

/** The dispatcher's screen: calls, units, and the call whose number is in the address. */
export function BoardPage() {
  const access = useCad();
  if (!canSeeBoard(access)) {
    return <Forbidden description="None of your ranks can see calls and units." />;
  }
  return (
    <div className="flex h-full flex-col">
      <PanicBar />
      <div className="min-h-0 flex-1">
        <Board />
      </div>
    </div>
  );
}

const samePath = (path: string) => path;

function Board() {
  const selection = parseSelection(useParams().callNumber);
  const navigate = useNavigate();
  const board = useBoardCalls();
  const wide = useMediaQuery("(min-width: 1100px)");
  const go: Go = (path, options) => void navigate(path, options);

  return wide ? (
    <WideBoard board={board} selection={selection} go={go} />
  ) : (
    <NarrowBoard board={board} selection={selection} go={go} />
  );
}

/** Open an address of the board. */
export type Go = (path: string, options?: { replace: boolean }) => void;

interface BoardLayoutProps {
  board: BoardCalls;
  selection: Selection;
  go: Go;
}

/** Everything at once, with two lines to drag. */
function WideBoard({ board, selection, go }: BoardLayoutProps) {
  const [columns, setColumns] = useRemembered("board-columns", 58);
  // Null: as tall as the units need, which leaves the rest to the call.
  const [rows, setRows] = useRemembered<number | null>("board-rows", null);
  const outer = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const units = useRef<HTMLDivElement>(null);
  const unitsShare = useHeightShare(units, right);

  const hasMap = useHasMap();
  const [mapOn, setMapOn] = useRemembered("board-map", false);
  // Picking a call puts it over the map until the map is asked for again.
  const [callOnTop, setCallOnTop] = useState(true);
  const selected = selectionPath(selection);
  useEffect(() => setCallOnTop(true), [selected]);

  const showMap = hasMap && mapOn && !(selection && callOnTop);
  const showLower = Boolean(selection) || showMap;

  return (
    <div ref={outer} className="flex h-full">
      <div className="min-w-0 shrink-0" style={{ width: `${columns}%` }}>
        <CallsList board={board} selection={selection} to={samePath} onSelect={go} />
      </div>
      <Divider
        label="Width of the calls"
        orientation="vertical"
        value={columns}
        min={35}
        max={72}
        measure={() => outer.current?.getBoundingClientRect()}
        onChange={setColumns}
        onReset={() => setColumns(58)}
      />
      <div ref={right} className="flex min-w-0 flex-1 flex-col">
        <div
          ref={units}
          className={showLower ? "flex min-h-0 shrink-0 flex-col" : "min-h-0 flex-1"}
          style={showLower ? (rows === null ? { maxHeight: "50%" } : { height: `${rows}%` }) : undefined}
        >
          <UnitsList calls={board.calls} selectedCall={selectedCall(board, selection)} onOpenCall={go} />
        </div>

        {showLower ? (
          <>
            <Divider
              label="Height of the units"
              orientation="horizontal"
              value={rows ?? unitsShare}
              min={15}
              max={80}
              measure={() => right.current?.getBoundingClientRect()}
              onChange={setRows}
              onReset={() => setRows(null)}
            />
            <div className="flex min-h-0 flex-1 flex-col bg-card">
              {hasMap ? (
                <div className="flex shrink-0 items-center gap-2 px-4 pt-2">
                  {selection ? (
                    <SegmentedControl
                      aria-label="Show"
                      value={showMap ? "map" : "call"}
                      onValueChange={(value) => {
                        if (value === "map") setMapOn(true);
                        if (value) setCallOnTop(value === "call");
                      }}
                    >
                      <SegmentedControlItem value="call">Call</SegmentedControlItem>
                      <SegmentedControlItem value="map">Map</SegmentedControlItem>
                    </SegmentedControl>
                  ) : (
                    <h2 className="px-2 text-2xl font-bold leading-9">Map</h2>
                  )}
                  {showMap ? (
                    <div className="ml-auto flex gap-1">
                      <Button variant="ghost" size="sm" onClick={() => openPart("map")}>
                        New window
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setMapOn(false)}>
                        Hide map
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className={showMap ? "min-h-0 flex-1 pt-2" : "min-h-0 flex-1"}>
                {showMap ? (
                  <LiveMap selected={selected} onOpenCall={go} />
                ) : (
                  <SelectedPanel board={board} selection={selection} go={go} />
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="flex min-h-14 shrink-0 items-center justify-between gap-3 px-6 pb-2">
            <SectionEmpty>Pick a call to see it here.</SectionEmpty>
            {hasMap ? (
              <Button variant="secondary" size="sm" onClick={() => setMapOn(true)}>
                Show map
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

/** One part at a time, and a call has the screen to itself. */
function NarrowBoard({ board, selection, go }: BoardLayoutProps) {
  const [part, setPart] = useState<"calls" | "units" | "map">("calls");
  const hasMap = useHasMap();

  if (selection) {
    return (
      <SelectedPanel
        board={board}
        selection={selection}
        go={go}
        back={<BackLink to={paths.board}>Board</BackLink>}
      />
    );
  }

  const switcher = (
    <SegmentedControl
      aria-label="Show"
      value={part}
      onValueChange={(value) => value && setPart(value as typeof part)}
    >
      <SegmentedControlItem value="calls">Calls</SegmentedControlItem>
      <SegmentedControlItem value="units">Units</SegmentedControlItem>
      {hasMap ? <SegmentedControlItem value="map">Map</SegmentedControlItem> : null}
    </SegmentedControl>
  );

  if (part === "units") return <UnitsList calls={board.calls} onOpenCall={go} switcher={switcher} />;
  if (part === "map" && hasMap) {
    return (
      <div className="flex h-full flex-col">
        <div className="px-6 py-4">{switcher}</div>
        <div className="min-h-0 flex-1">
          <LiveMap onOpenCall={go} />
        </div>
      </div>
    );
  }
  return <CallsList board={board} selection={null} to={samePath} onSelect={go} switcher={switcher} />;
}

/** Whatever the address points at: a call, a 911 from the game, or nothing that exists. */
export function SelectedPanel({ board, selection, go, back }: BoardLayoutProps & { back?: ReactNode }) {
  const { status } = useLiveState();
  if (!selection) return null;

  if ("incomingId" in selection) {
    const { incomingId } = selection;
    // Somebody made it a call: carry on there.
    const added = board.calls.find((call) => call.externalRef === incomingId);
    if (added) return <Moved to={paths.call(added.callNumber)} go={go} />;
    const call = board.incoming.find((entry) => entry.externalId === incomingId);
    if (!call && (status === "connecting" || board.checkingIncoming)) {
      return <LoadingState label="Loading the call…" />;
    }
    return (
      <IncomingPanel
        key={incomingId}
        call={call}
        back={back}
        onCreated={(created: CallRow) => go(paths.call(created.callNumber))}
      />
    );
  }

  if ("callNumber" in selection) {
    const { callNumber } = selection;
    return (
      <CallPanel
        key={callNumber}
        callNumber={callNumber}
        listed={board.calls.find((call) => call.callNumber === callNumber)}
        onEnded={() => go(paths.board)}
        back={back}
      />
    );
  }

  return (
    <PanelFrame label="Call" back={back}>
      <SectionEmpty>There is no call with that number.</SectionEmpty>
    </PanelFrame>
  );
}

/** Replaces the old address, or going back would land on it again. */
function Moved({ to, go }: { to: string; go: Go }) {
  useEffect(() => go(to, { replace: true }), []);
  return null;
}

const selectedCall = (board: BoardCalls, selection: Selection) =>
  selection && "callNumber" in selection
    ? board.calls.find((call) => call.callNumber === selection.callNumber)
    : undefined;

/** How much of `outer` the box takes, in percent. */
function useHeightShare(
  box: React.RefObject<HTMLElement | null>,
  outer: React.RefObject<HTMLElement | null>
): number {
  const [share, setShare] = useState(50);
  useEffect(() => {
    if (!box.current || !outer.current) return;
    const observer = new ResizeObserver(() => {
      if (box.current && outer.current?.clientHeight) {
        setShare((box.current.clientHeight / outer.current.clientHeight) * 100);
      }
    });
    observer.observe(box.current);
    observer.observe(outer.current);
    return () => observer.disconnect();
  }, [box, outer]);
  return share;
}
