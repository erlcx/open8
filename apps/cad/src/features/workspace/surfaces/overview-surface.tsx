import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, PhoneCall, Radio, Wrench } from "lucide-react";
import { EmptyState, EntityIcon, Grid, Skeleton, Stat, StatusDot, type StatusTone } from "@openten8/ui";

import { openCallsQuery, unitsQuery } from "../../../lib/query";
import { canSeeSurface, surfaceRegistry, type SurfaceProps } from "../../../lib/surfaces";
import { useLiveState, type LiveStatus } from "../live-state";
import { SectionHeading } from "../section";
import { useWorkspace } from "../workspace-context";

/** Map the live transport status to the status hero's tone + copy. */
function liveSummary(
  status: LiveStatus,
  players: number,
  queue: number
): { tone: StatusTone; title: string; detail: string } {
  switch (status) {
    case "live":
      return {
        tone: "online",
        title: "Game server online",
        detail:
          `${players} ${players === 1 ? "player" : "players"} in-game` +
          (queue > 0 ? ` · ${queue} queued` : "")
      };
    case "offline":
      return {
        tone: "offline",
        title: "Game server offline",
        detail: "No one is in the server right now."
      };
    case "no-data":
      return {
        tone: "neutral",
        title: "Not connected",
        detail: "Connect your game server in the CMS under Game integration."
      };
    case "stale":
      return {
        tone: "away",
        title: "Live data paused",
        detail: "Live game data stopped updating."
      };
    case "disconnected":
      return {
        tone: "busy",
        title: "Reconnecting…",
        detail: "Reconnecting to the live game feed…"
      };
    default:
      return {
        tone: "neutral",
        title: "Connecting…",
        detail: "Connecting to the live game feed…"
      };
  }
}

/**
 * The default workspace surface: a member's CAD home. It leads with the live
 * game-server status (the most useful at-a-glance signal), then the member's
 * departments and the tools their role can open — each tool launches its panel
 * into the workspace. Live data is complementary, never authoritative.
 */
export function OverviewSurface({ access }: SurfaceProps) {
  const { state, status } = useLiveState();
  const { openSurface } = useWorkspace();

  const isLive = status === "live" && state !== null;
  const players = state?.players.length ?? 0;
  const summary = liveSummary(status, players, state?.queue ?? 0);

  // At-a-glance board numbers, for members who can see dispatch.
  const canBoard =
    access.capabilities.canDispatch ||
    access.capabilities.canManageCalls ||
    access.capabilities.canManageUnits ||
    access.capabilities.canManageFireEms;
  const openCalls = useQuery({ ...openCallsQuery(), enabled: canBoard });
  const onDutyUnits = useQuery({ ...unitsQuery(), enabled: canBoard });

  // Every panel this member's role can open (their "tools"), minus this overview.
  const tools = surfaceRegistry.filter(
    (surface) => surface.key !== "overview" && canSeeSurface(access, surface)
  );

  return (
    <div className="space-y-6 p-4">
      {/* Live server status */}
      <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-4">
        <StatusDot tone={summary.tone} pulse={isLive} size="lg" className="mt-1 self-start" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Radio aria-hidden className="size-4 text-muted-foreground" />
            <span className="font-semibold text-foreground">{summary.title}</span>
          </div>
          <p className="text-sm text-muted-foreground">{summary.detail}</p>
        </div>
        {isLive ? (
          <div className="shrink-0 text-right">
            <div className="text-2xl font-bold leading-none tabular-nums">{players}</div>
            <div className="text-label">in-game</div>
          </div>
        ) : null}
      </div>

      {/* Board glance */}
      {canBoard ? (
        <Grid ruled minColumnWidth="10rem" className="[--ruled-cell:var(--card)]">
          <BoardStat
            label="Open calls"
            icon={<PhoneCall aria-hidden />}
            count={openCalls.data?.length}
            pending={openCalls.isPending}
            failed={openCalls.isError}
            onOpen={() => openSurface("dispatch-calls")}
          />
          <BoardStat
            label="Units on duty"
            icon={<Radio aria-hidden />}
            count={onDutyUnits.data?.length}
            pending={onDutyUnits.isPending}
            failed={onDutyUnits.isError}
            onOpen={() => openSurface("dispatch-units")}
          />
        </Grid>
      ) : null}

      {/* Departments */}
      <section className="space-y-2">
        <SectionHeading icon={<Building2 aria-hidden />}>Your departments</SectionHeading>
        {access.departments.length === 0 ? (
          <EmptyState
            icon={<Building2 aria-hidden />}
            title="No departments"
            description="You're not assigned to a department in this community yet."
          />
        ) : (
          <Grid ruled minColumnWidth="12rem" className="[--ruled-cell:var(--card)]">
            {access.departments.map((department) => (
              <div key={department.id} className="flex items-center gap-3 p-3">
                <EntityIcon src={department.iconUrl} alt="" className="size-9" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-foreground">
                    {department.name}
                  </div>
                  {department.callsign ? (
                    <div className="font-mono text-xs text-muted-foreground">
                      {department.callsign}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
          </Grid>
        )}
      </section>

      {/* Tools — each launches its panel into the workspace */}
      <section className="space-y-2">
        <SectionHeading icon={<Wrench aria-hidden />}>Your tools</SectionHeading>
        {tools.length === 0 ? (
          <EmptyState
            icon={<Wrench aria-hidden />}
            title="No tools available"
            description="Either no CAD modules are enabled for this community, or your ranks don't grant access to them yet."
          />
        ) : (
          <>
            <Grid ruled minColumnWidth="11rem" className="[--ruled-cell:var(--card)]">
              {tools.map((surface) => (
                <button
                  key={surface.key}
                  type="button"
                  onClick={() => openSurface(surface.key)}
                  className="flex items-center gap-3 p-3 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center bg-muted text-muted-foreground [&_svg]:size-4">
                    {surface.icon}
                  </span>
                  <span className="min-w-0 truncate text-sm font-medium text-foreground">
                    {surface.title}
                  </span>
                </button>
              ))}
            </Grid>
            <p className="mt-2 text-xs text-muted-foreground">
              Opens as a docked panel. Rearrange, float, or focus panels from each panel's menu.
            </p>
          </>
        )}
      </section>
    </div>
  );
}

/**
 * One at-a-glance board number, through the shared `Stat`. The count is only
 * rendered once it's real: mid-flight it's a skeleton rather than a confident
 * "0", and a failed fetch says so instead of reading as "nothing happening".
 */
function BoardStat({
  label,
  icon,
  count,
  pending,
  failed,
  onOpen
}: {
  label: string;
  icon: ReactNode;
  count: number | undefined;
  pending: boolean;
  failed: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <Stat
        label={label}
        icon={icon}
        value={
          pending ? (
            <Skeleton className="h-7 w-10" />
          ) : failed ? (
            <span className="text-base font-medium text-destructive">Unavailable</span>
          ) : (
            count ?? 0
          )
        }
      />
    </button>
  );
}
