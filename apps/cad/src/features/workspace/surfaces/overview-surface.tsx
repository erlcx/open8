import { useQuery } from "@tanstack/react-query";
import { DepartmentCrest } from "@open8/ui";

import { openCallsQuery, unitsQuery } from "../../../lib/query";
import { canSeeSurface, surfaceRegistry, type SurfaceProps } from "../../../lib/surfaces";
import { useLiveState, type LiveStatus } from "../live-state";
import { SectionEmpty, SectionHeading } from "../section";
import { useWorkspace } from "../workspace-context";

const GAME_STATUS: Record<Exclude<LiveStatus, "live">, string> = {
  offline: "Server offline",
  "no-data": "Not connected",
  stale: "Not updating",
  disconnected: "Reconnecting…",
  connecting: "Connecting…"
};

/**
 * A member's CAD home: what's going on, their departments, and every panel their ranks
 * can open.
 */
export function OverviewSurface({ access }: SurfaceProps) {
  const { state, status } = useLiveState();
  const { openSurface, canOpenSurface } = useWorkspace();

  const canSeeCalls = canOpenSurface("dispatch-calls");
  const canSeeUnits = canOpenSurface("dispatch-units");
  const calls = useQuery({ ...openCallsQuery(), enabled: canSeeCalls });
  const units = useQuery({ ...unitsQuery(), enabled: canSeeUnits });

  const tools = surfaceRegistry.filter(
    (surface) => surface.key !== "overview" && canSeeSurface(access, surface)
  );

  return (
    <div className="space-y-6 px-4 pb-4 pt-1">
      <ul className="-mx-2">
        {canSeeCalls ? (
          <li>
            <NowRow
              label="Open calls"
              value={calls.isError ? "Couldn't load" : calls.data?.length}
              onOpen={() => openSurface("dispatch-calls")}
            />
          </li>
        ) : null}
        {canSeeUnits ? (
          <li>
            <NowRow
              label="Units on duty"
              value={units.isError ? "Couldn't load" : units.data?.length}
              onOpen={() => openSurface("dispatch-units")}
            />
          </li>
        ) : null}
        <li className="flex min-h-9 items-center justify-between gap-4 px-2 text-sm">
          Players in the game
          {status === "live" && state ? (
            <span className="font-bold tabular-nums">
              {state.players.length}
              {state.queue ? (
                <span className="font-normal text-muted-foreground"> and {state.queue} waiting</span>
              ) : null}
            </span>
          ) : (
            <span className="text-muted-foreground">
              {status === "live" ? GAME_STATUS.connecting : GAME_STATUS[status]}
            </span>
          )}
        </li>
      </ul>

      <section className="space-y-2">
        <SectionHeading>Your departments</SectionHeading>
        {access.departments.length === 0 ? (
          <SectionEmpty>You're not in a department.</SectionEmpty>
        ) : (
          <ul className="space-y-2">
            {access.departments.map((department) => (
              <li key={department.id} className="flex items-center gap-3 text-sm">
                <DepartmentCrest department={department} size="sm" />
                <span className="min-w-0 flex-1 truncate">{department.name}</span>
                <span className="text-callsign">{department.callsign}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <SectionHeading>Open a panel</SectionHeading>
        {tools.length === 0 ? (
          <SectionEmpty>None of your ranks can use the CAD's panels yet.</SectionEmpty>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {tools.map((surface) => (
              <button
                key={surface.key}
                type="button"
                onClick={() => openSurface(surface.key)}
                className="min-h-9 rounded bg-secondary px-3 text-sm font-semibold outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                {surface.title}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/** A live number that opens the board it counts. Blank until it's real, never a false 0. */
function NowRow({
  label,
  value,
  onOpen
}: {
  label: string;
  value: number | string | undefined;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-9 w-full items-center justify-between gap-4 rounded px-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      {label}
      <span className="font-bold tabular-nums">{value}</span>
    </button>
  );
}
