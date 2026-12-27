import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, LogOut, PhoneCall, UserPlus } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  useToast
} from "@open8/ui";

import { api, type CadAccess } from "../../lib/api";
import { errorMessage } from "@open8/api-client";
import { useUnitStatuses } from "../../lib/cad-options";
import { invalidateDispatch, unitsQuery } from "../../lib/query";
import { useWorkspace } from "../workspace/workspace-context";
import { openCallDetail } from "./calls-surface";
import { GoOnDutyDialog } from "./go-on-duty-dialog";
import { UnitStatusBadge } from "./shared";

/** The widget reads the same websocket-fed units key as the board surfaces. */

/**
 * The Top Bar duty widget: the member's own duty loop, available from every
 * layout — go on duty, see and set your unit's status, jump to your current
 * call, go off duty. Renders nothing for members without `cad.units.manage`;
 * dispatchers keep the full board in the Units panel.
 */
export function DutyWidget({ access }: { access: CadAccess }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { settable } = useUnitStatuses();
  const ws = useWorkspace();
  const [onDutyOpen, setOnDutyOpen] = useState(false);

  // Mirrors the API's unit-manager gate: fire/EMS operators run units too.
  const canManageUnits =
    access.capabilities.canManageUnits || access.capabilities.canManageFireEms;

  const units = useQuery({ ...unitsQuery(), enabled: canManageUnits });

  const myUnit = units.data?.find((unit) => unit.membershipId === access.membershipId) ?? null;

  const setStatus = useMutation({
    mutationFn: (status: string) => api.setUnitStatus(myUnit!.id, { status }),
    onSuccess: () => {
      invalidateDispatch(queryClient);
      toast({ title: "Status updated", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const offDuty = useMutation({
    mutationFn: () => api.goOffDuty(myUnit!.id),
    onSuccess: () => {
      invalidateDispatch(queryClient);
      toast({ title: "Off duty", variant: "success" });
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  if (!canManageUnits) return null;

  // Whoever may see the board may open their own call from here.
  const canOpenCalls = ws.canOpenSurface("dispatch-calls");

  if (!myUnit) {
    return (
      <>
        <Button size="sm" variant="outline" className="h-7 px-2.5" onClick={() => setOnDutyOpen(true)}>
          <UserPlus aria-hidden />
          Go on duty
        </Button>
        <GoOnDutyDialog
          access={access}
          open={onDutyOpen}
          onOpenChange={setOnDutyOpen}
          onDone={() => undefined}
        />
      </>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="h-7 gap-1.5 px-2">
          <span className="font-mono text-xs font-medium">{myUnit.callsign ?? "On duty"}</span>
          <UnitStatusBadge status={myUnit.status} />
          <ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[13rem]">
        <DropdownMenuLabel>
          {myUnit.memberName} · {myUnit.departmentName ?? "No department"}
        </DropdownMenuLabel>
        {myUnit.assignedCallId && myUnit.assignedCallNumber !== null && canOpenCalls ? (
          <DropdownMenuItem
            onSelect={() => openCallDetail(ws, access, myUnit.assignedCallId!, myUnit.assignedCallNumber)}
          >
            <PhoneCall aria-hidden className="size-4" />
            Open call #{myUnit.assignedCallNumber}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Status</DropdownMenuLabel>
        {settable.map(({ key, label }) => (
          <DropdownMenuItem
            key={key}
            disabled={setStatus.isPending || key === myUnit.status}
            onSelect={() => setStatus.mutate(key)}
          >
            <span className="flex size-4 items-center justify-center">
              {key === myUnit.status ? <Check aria-hidden className="size-4" /> : null}
            </span>
            {label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={offDuty.isPending} onSelect={() => offDuty.mutate()}>
          <LogOut aria-hidden className="size-4" />
          Go off duty
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
