import { useRef, useState } from "react";
import { useMatch, useNavigate } from "react-router-dom";
import { Check, Search, Volume2, VolumeX } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Kbd,
  Popover,
  PopoverAnchor,
  PopoverContent
} from "@open8/ui";

import { canGoOnDuty, canRunBoard, canSeeBoard } from "../../lib/access";
import { useAlertSound } from "../../lib/alerts";
import type { UnitSummary } from "../../lib/api";
import { useUnitStatuses } from "../../lib/cad-options";
import { paths } from "../../lib/paths";
import { useShortcuts } from "../../lib/shortcuts";
import { UnitStatus } from "../dispatch/shared";
import { useDutyActions, useMyUnit } from "../duty/use-duty";
import { LookupPanel } from "../lookup/lookup-panel";
import { canLookUp } from "../lookup/use-lookup";
import { useCad } from "./cad-context";

/** The patrol page is made of these same parts, only bigger. */
const useOnPatrol = () => useMatch(paths.patrol) !== null;

/** Look someone up from any screen. The answer opens over the box and leaves the board alone. */
export function TopBarSearch() {
  const access = useCad();
  const shown = !useOnPatrol() && canLookUp(access);
  const [open, setOpen] = useState(false);
  useShortcuts({ "/": () => setOpen(true) }, shown);
  if (!shown) return null;

  const placeholder = canSeeBoard(access) ? "Plate, name or call" : "Plate or name";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className="flex w-full max-w-[300px] justify-end">
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen(true)}
            className="hidden h-9 w-full items-center justify-between rounded border border-input bg-background px-3 text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring xl:flex"
          >
            <span className="truncate">{placeholder}</span>
            <Kbd>/</Kbd>
          </button>
          <IconButton label={`Look up a ${placeholder.toLowerCase()}`} className="xl:hidden" onClick={() => setOpen(true)}>
            <Search />
          </IconButton>
        </div>
      </PopoverAnchor>
      <PopoverContent
        aria-label="Look up"
        align="end"
        sideOffset={-40}
        collisionPadding={8}
        className="max-h-[calc(100dvh-1rem)] w-[min(30rem,calc(100vw-1rem))] overflow-y-auto p-3"
      >
        <LookupPanel autoFocus onLeave={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** Your unit and the sound of alerts, at the right of the top bar. */
export function TopBarDuty() {
  const access = useCad();
  const onPatrol = useOnPatrol();
  if (!canSeeBoard(access)) return null;
  return (
    <>
      <SoundSwitch showHint={onPatrol} />
      {/* A phone has no room for it, and Patrol is one tap away there. */}
      {canGoOnDuty(access) && !onPatrol ? (
        <div className="hidden shrink-0 md:block">
          <Duty />
        </div>
      ) : null}
    </>
  );
}

/** `showHint`: say it in words where the top bar has room for it. */
function SoundSwitch({ showHint }: { showHint: boolean }) {
  const { sound, setMuted } = useAlertSound();
  // Pressing the button already lets sound through, so go by what it said before that.
  const before = useRef(sound);
  const remember = () => (before.current = sound);
  const label = {
    on: "Alert sounds are on. Mute them",
    muted: "Alert sounds are muted. Turn them on",
    blocked: "Your browser keeps alerts silent until you click something here"
  }[sound];
  return (
    <span className="flex shrink-0 items-center gap-1">
      {showHint && sound === "blocked" ? (
        <span className="hidden text-[13px] text-warning min-[440px]:inline">Click for sound</span>
      ) : null}
      <IconButton
        label={label}
        aria-pressed={sound === "muted"}
        className={sound === "blocked" ? "text-warning" : undefined}
        onPointerDown={remember}
        onKeyDown={remember}
        onClick={() => setMuted(before.current === "on")}
      >
        {sound === "on" ? <Volume2 /> : <VolumeX />}
      </IconButton>
    </span>
  );
}

function Duty() {
  const access = useCad();
  const { units, unit } = useMyUnit();
  const { goOnDuty } = useDutyActions();

  if (unit) return <DutyMenu unit={unit} />;
  // Someone running the board has no need to be a unit. They can still do it from Patrol.
  if (!units.data || canRunBoard(access)) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      loading={goOnDuty.isPending}
      onClick={() => goOnDuty.mutate(undefined)}
    >
      Go on duty
    </Button>
  );
}

function DutyMenu({ unit }: { unit: UnitSummary }) {
  const navigate = useNavigate();
  const { settable } = useUnitStatuses();
  const { setStatus, goOffDuty } = useDutyActions();
  const callNumber = unit.assignedCallNumber;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost" className="gap-2.5 text-foreground">
          <span className="text-callsign">{unit.callsign ?? "On duty"}</span>
          <UnitStatus status={unit.status} className="font-normal text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[13rem]">
        {callNumber === null ? null : (
          <>
            <DropdownMenuItem onSelect={() => navigate(paths.call(callNumber))}>
              Open call #{callNumber}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuLabel>Status</DropdownMenuLabel>
        {settable.map(({ key, label }) => (
          <DropdownMenuItem
            key={key}
            disabled={key === unit.status}
            onSelect={() => setStatus.mutate({ unitId: unit.id, status: key })}
          >
            <span className="flex size-4 items-center justify-center">
              {key === unit.status ? <Check aria-label="Now" className="size-4" /> : null}
            </span>
            {label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => goOffDuty.mutate(unit.id)}>Go off duty</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
