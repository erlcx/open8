import { useState, type CSSProperties } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button, cn, DepartmentPlate, useToast } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { canStartOwnCall } from "../../lib/access";
import { api, type UnitSummary } from "../../lib/api";
import { optionSolid, useUnitStatuses } from "../../lib/cad-options";
import { usePanics } from "../../lib/query";
import { useShortcuts } from "../../lib/shortcuts";
import { GoOnDutyDialog } from "../dispatch/go-on-duty-dialog";
import { Elapsed, UnitStatus } from "../dispatch/shared";
import { HoldButton } from "../duty/hold-button";
import { usePanicActions } from "../duty/panic-bar";
import { useDutyActions, usualDepartment } from "../duty/use-duty";
import { useCad } from "../shell/cad-context";

export function OffDuty() {
  const access = useCad();
  const { goOnDuty } = useDutyActions();
  const [changing, setChanging] = useState(false);
  const department = usualDepartment(access);

  return (
    <section aria-label="Your unit" className="space-y-4 bg-card p-[18px]">
      <div>
        <h1 className="text-2xl font-bold leading-8">Off duty</h1>
        <p className="flex min-h-6 items-center gap-2 text-sm text-muted-foreground">
          {department ? (
            <>
              <DepartmentPlate department={department} />
              {department.callsign ? (
                <span className="text-callsign text-foreground">{department.callsign}</span>
              ) : (
                "No callsign"
              )}
            </>
          ) : (
            "No department or callsign"
          )}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="lg" loading={goOnDuty.isPending} onClick={() => goOnDuty.mutate(undefined)}>
          Go on duty
        </Button>
        <Button size="lg" variant="ghost" className="px-4 text-sm" onClick={() => setChanging(true)}>
          {department ? "Change department or callsign" : "Set a callsign"}
        </Button>
      </div>
      <GoOnDutyDialog access={access} open={changing} onOpenChange={setChanging} />
    </section>
  );
}

/** Columns for rows of about the same length, so that no button is left alone on the last. */
const columnsFor = (count: number, most: number) => Math.ceil(count / Math.ceil(count / most)) || 1;

export function OnDuty({ unit }: { unit: UnitSummary }) {
  const { settable } = useUnitStatuses();
  const { setStatus, goOffDuty } = useDutyActions();
  const panic = usePanics().find((entry) => entry.membershipId === unit.membershipId);

  const change = (status: string) => {
    if (status !== unit.status) setStatus.mutate({ unitId: unit.id, status });
  };
  useShortcuts(
    Object.fromEntries(
      settable.slice(0, 9).map(({ key }, index) => [String(index + 1), () => change(key)])
    )
  );

  return (
    <section aria-label="Your unit" className="space-y-3.5 bg-card p-[18px] pb-3 [container-type:inline-size]">
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
          <h1 className="min-w-0 truncate text-[30px] leading-[42px] text-callsign">
            {unit.callsign ?? unit.memberName}
          </h1>
          <div className="text-sm leading-[18px]">
            <UnitStatus status={unit.status} className="font-semibold" />
            <Elapsed since={unit.statusSince} className="block text-[13px] text-muted-foreground" />
          </div>
        </div>
        {panic ? null : <PanicButton />}
      </div>

      {panic ? <OwnPanic id={panic.id} raisedAt={panic.raisedAt} answeredBy={panic.acknowledgedAt ? (panic.acknowledgedByName ?? "Dispatch") : null} /> : null}

      <div
        className="flex flex-wrap gap-1.5 [--columns:var(--narrow)] [@container(min-width:27rem)]:[--columns:var(--wide)]"
        style={{ "--narrow": columnsFor(settable.length, 4), "--wide": columnsFor(settable.length, 5) } as CSSProperties}
      >
        {settable.map(({ key, label, color }, index) => {
          const current = unit.status === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={current}
              onClick={() => change(key)}
              className={cn(
                "flex min-h-14 min-w-0 flex-[1_0_calc(100%/var(--columns)-0.375rem)] flex-col items-center justify-center rounded text-[13px] font-semibold leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                current ? optionSolid[color] : "bg-secondary hover:bg-accent"
              )}
            >
              <span className="max-w-full truncate">{label}</span>
              {index < 9 ? (
                <span className={cn("text-xs font-medium", !current && "text-muted-foreground")}>
                  {index + 1}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
          {unit.department ? <DepartmentPlate department={unit.department} /> : null}
          {unit.callsign ? <span className="truncate">{unit.memberName}</span> : null}
        </span>
        <Button
          size="xs"
          variant="ghost"
          className="-mr-2"
          loading={goOffDuty.isPending}
          onClick={() => goOffDuty.mutate(unit.id)}
        >
          Go off duty
        </Button>
      </div>
      <GameCommands />
    </section>
  );
}

/** What works from the game's chat, once a command from there has been read. */
function GameCommands() {
  const access = useCad();
  if (!access.gameCommands) return null;
  return (
    <p className="border-t border-border pt-2.5 text-[13px] leading-5 text-muted-foreground">
      In the game's chat, type{" "}
      {canStartOwnCall(access) ? (
        <>
          <code className="text-foreground">;ts LKD402 no lights</code> for a traffic stop, or{" "}
        </>
      ) : null}
      <code className="text-foreground">;panic</code> to call for help.
    </p>
  );
}

function PanicButton() {
  const { toast } = useToast();
  const raise = useMutation({
    mutationFn: () => api.raisePanic(),
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });
  return (
    <HoldButton
      label="Hold for panic"
      holdingLabel="Keep holding"
      disabled={raise.isPending}
      onHeld={() => raise.mutate()}
      className="h-[46px] w-[154px] shrink-0 text-base"
    />
  );
}

/** What became of your own call for help. */
function OwnPanic({
  id,
  raisedAt,
  answeredBy
}: {
  id: string;
  raisedAt: string;
  answeredBy: string | null;
}) {
  const { clear } = usePanicActions();
  return (
    <div
      role="alert"
      className="flex items-center gap-3 rounded bg-destructive-solid px-3.5 py-2.5 text-destructive-foreground"
    >
      <p className="min-w-0 flex-1">
        <span className="block font-bold">{answeredBy ? `${answeredBy} has it` : "Help was called"}</span>
        <span className="block text-[13px] leading-[18px]">
          {answeredBy ? "They know you need help. " : "Everyone on the board can see it. "}
          <Elapsed since={raisedAt} />
        </span>
      </p>
      <Button
        size="sm"
        className="shrink-0 bg-background/30 text-foreground hover:bg-background/50"
        loading={clear.isPending}
        onClick={() => clear.mutate(id)}
      >
        Clear panic
      </Button>
    </div>
  );
}
