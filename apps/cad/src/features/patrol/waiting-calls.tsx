import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button, DepartmentPlate } from "@open8/ui";

import type { UnitSummary } from "../../lib/api";
import { useCallPriorities } from "../../lib/cad-options";
import { paths } from "../../lib/paths";
import { openCallsQuery, unitsQuery } from "../../lib/query";
import { Elapsed, PrioritySquare, UnitStatus } from "../dispatch/shared";
import { useDutyActions } from "../duty/use-duty";

/** Calls nobody is on yet, most urgent first. */
export function WaitingCalls({ unit }: { unit: UnitSummary }) {
  const calls = useQuery(openCallsQuery());
  const priorities = useCallPriorities();
  const { takeCall } = useDutyActions();
  const waiting = (calls.data ?? [])
    .filter((call) => call.units.length === 0)
    .sort(
      (a, b) =>
        priorities.position(a.priority) - priorities.position(b.priority) ||
        a.createdAt.localeCompare(b.createdAt)
    );

  return (
    <section className="border-t border-border p-[18px]">
      <h2 className="text-[17px] font-semibold leading-6">
        Waiting{" "}
        <span className="font-sans text-sm font-normal text-muted-foreground">{waiting.length || null}</span>
      </h2>
      {waiting.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">No calls waiting.</p>
      ) : (
        <ul className="mt-1">
          {waiting.map((call) => (
            <li key={call.id} className="flex min-h-11 items-center gap-2.5 py-1 text-sm">
              <PrioritySquare priority={call.priority} />
              <Link
                to={paths.call(call.callNumber)}
                className="group min-w-0 flex-1 rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="block truncate font-semibold group-hover:underline">{call.type}</span>
                {call.location ? (
                  <span className="block truncate text-[13px] leading-[18px] text-muted-foreground">
                    {call.location}
                  </span>
                ) : null}
              </Link>
              <span className="text-callsign">{call.postal}</span>
              <Elapsed since={call.createdAt} className="min-w-11 text-right text-callsign text-muted-foreground" />
              <Button
                size="sm"
                variant="secondary"
                aria-label={`Take call #${call.callNumber}, ${call.type}`}
                disabled={takeCall.isPending}
                onClick={() => takeCall.mutate({ callId: call.id, unitId: unit.id })}
              >
                Take
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Who else is out there, folded away behind how many. */
export function OtherUnits({ unit }: { unit: UnitSummary }) {
  const units = useQuery(unitsQuery());
  const [open, setOpen] = useState(false);
  const others = (units.data ?? [])
    .filter((other) => other.id !== unit.id)
    .sort((a, b) =>
      (a.callsign ?? a.memberName).localeCompare(b.callsign ?? b.memberName, undefined, { numeric: true })
    );

  return (
    <section className="border-t border-border p-[18px] text-sm">
      {others.length === 0 ? (
        <p className="text-muted-foreground">No other units on duty.</p>
      ) : (
        <>
          <Button
            size="xs"
            variant="ghost"
            className="-ml-2 text-sm"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? "Hide" : "Show"} {others.length} other {others.length === 1 ? "unit" : "units"} on duty
          </Button>
          {open ? (
            <ul className="mt-1">
              {others.map((other) => (
                <li key={other.id} className="flex min-h-8 items-center gap-3">
                  {other.callsign ? <span className="w-16 shrink-0 truncate text-callsign">{other.callsign}</span> : null}
                  <span className="min-w-0 flex-1 truncate">{other.memberName}</span>
                  {other.department ? <DepartmentPlate department={other.department} /> : null}
                  <UnitStatus status={other.status} className="w-28 shrink-0" />
                  <span className="w-8 shrink-0 text-right text-muted-foreground">
                    {other.assignedCallNumber === null ? null : `#${other.assignedCallNumber}`}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </section>
  );
}
