import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronLeft, X } from "lucide-react";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ErrorState,
  IconButton,
  Input,
  LoadingState,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { canRunBoard, canSeeRecords } from "../../lib/access";
import {
  api,
  ApiError,
  type Call,
  type CallNote,
  type CallRow,
  type CallVehicle,
  type UnitSummary
} from "../../lib/api";
import { formatDateTime } from "../../lib/dates";
import { canUseModule } from "../../lib/modules";
import { paths } from "../../lib/paths";
import { cadKeys } from "../../lib/query";
import { SectionEmpty } from "../../components/section";
import { CallFormDialog } from "../dispatch/call-form-dialog";
import { Elapsed, PrioritySquare, UnitStatus } from "../dispatch/shared";
import { useCad } from "../shell/cad-context";
import { isOpenCall, unitName, useBoardUnits } from "./board-data";
import { CancelCallDialog, CloseCallDialog } from "./end-call-dialogs";
import { useRefreshBoard, useUnitActions } from "./use-board-actions";

/** One call: where it is, who is on it, and what has happened. Ended calls only read. */
export function CallPanel({
  callNumber,
  listed,
  onEnded,
  back
}: {
  callNumber: number;
  /** The same call from the open board, on screen while the rest loads. */
  listed?: Call;
  /** This member closed or cancelled it. */
  onEnded: () => void;
  /** The way back, where the call has the screen to itself. */
  back?: ReactNode;
}) {
  const access = useCad();
  const runs = canRunBoard(access);
  const canEdit = access.capabilities.canManageCalls || access.capabilities.canManageFireEms;
  const [dialog, setDialog] = useState<"edit" | "close" | "cancel" | null>(null);

  const detail = useQuery({
    queryKey: cadKeys.call(String(callNumber)),
    queryFn: () => api.getCall(String(callNumber)),
    staleTime: Infinity,
    retry: (count, error) => !(error instanceof ApiError) && count < 2
  });
  const call: CallRow | undefined = detail.data?.call ?? listed;

  if (!call) {
    const missing = detail.error instanceof ApiError && detail.error.code === "not_found";
    return (
      <PanelFrame label="Call" back={back}>
        {detail.isPending ? (
          <LoadingState label="Loading the call…" />
        ) : missing ? (
          <SectionEmpty>There is no call #{callNumber}.</SectionEmpty>
        ) : (
          <ErrorState
            title="Couldn't load the call"
            description={errorMessage(detail.error)}
            onRetry={() => void detail.refetch()}
          />
        )}
      </PanelFrame>
    );
  }

  const open = isOpenCall(call);
  const units = detail.data?.units ?? listed?.units ?? [];
  // Someone on patrol may add notes to the call they're on.
  const onThisCall = units.some((unit) => unit.membershipId === access.membershipId);
  const canWrite = open && (runs || (access.capabilities.canSelfDispatch && onThisCall));

  return (
    <PanelFrame
      label={`Call #${call.callNumber}`}
      back={back}
      footer={
        canWrite || (open && runs) ? (
          <div className="flex flex-wrap items-center gap-3">
            {canWrite ? <NoteBox key={call.id} callId={call.id} /> : null}
            {runs ? (
              <div className="ml-auto flex gap-2">
                <Button variant="ghost" onClick={() => setDialog("cancel")}>
                  Cancel call
                </Button>
                <Button variant="secondary" onClick={() => setDialog("close")}>
                  Close call
                </Button>
              </div>
            ) : null}
          </div>
        ) : null
      }
    >
      <CallHeading
        lead={<PrioritySquare priority={call.priority} />}
        title={call.type}
        number={`#${call.callNumber}`}
        time={open ? <Elapsed since={call.createdAt} /> : null}
      />
      <div className="flex items-start gap-3 pl-9">
        <div className="min-w-0 flex-1 text-[15px] leading-[22px]">
          {call.location || call.postal ? (
            <p className="break-words">
              {call.location}
              {call.location && call.postal ? ", " : null}
              {call.postal ? `postal ${call.postal}` : null}
            </p>
          ) : (
            <p className="text-muted-foreground">No place given.</p>
          )}
          {call.description ? (
            <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{call.description}</p>
          ) : null}
        </div>
        {open && canEdit ? (
          <Button variant="secondary" size="sm" onClick={() => setDialog("edit")}>
            Edit
          </Button>
        ) : null}
      </div>

      {open ? null : (
        <div className="mt-4 rounded bg-muted px-3.5 py-2.5 text-sm">
          <p>
            <span className="font-semibold">{call.status === "cancelled" ? "Cancelled" : "Closed"}</span>
            {call.cancelledAt ?? call.resolvedAt
              ? `, ${formatDateTime((call.cancelledAt ?? call.resolvedAt)!)}`
              : null}
          </p>
          {call.closingSummary ? (
            <p className="whitespace-pre-wrap break-words">{call.closingSummary}</p>
          ) : null}
        </div>
      )}

      {call.plate && detail.data ? (
        <Vehicle plate={call.plate} vehicle={detail.data.vehicle} />
      ) : null}
      {open ? <AssignedUnits call={call} units={units} /> : null}
      <Notes notes={detail.data?.notes} open={open} />

      {dialog === "edit" ? <CallFormDialog call={call} onClose={() => setDialog(null)} /> : null}
      {dialog === "close" ? (
        <CloseCallDialog call={call} onClose={() => setDialog(null)} onEnded={onEnded} />
      ) : null}
      {dialog === "cancel" ? (
        <CancelCallDialog call={call} onClose={() => setDialog(null)} onEnded={onEnded} />
      ) : null}
    </PanelFrame>
  );
}

/** The panel's scrolling part, with what you type in or press always in reach under it. */
export function PanelFrame({
  label,
  back,
  footer,
  children
}: {
  label: string;
  back?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className="flex h-full min-h-0 flex-col bg-card text-sm">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-4 lg:px-6">
        {back}
        {children}
      </div>
      {footer ? <div className="shrink-0 px-4 pb-4 pt-1 lg:px-6">{footer}</div> : null}
    </section>
  );
}

export function CallHeading({
  lead,
  title,
  number,
  time
}: {
  lead: ReactNode;
  title: string;
  number?: string;
  time: ReactNode;
}) {
  return (
    <header className="flex items-start gap-3 pb-1">
      <span className="flex h-[30px] items-center">{lead}</span>
      <h2 className="min-w-0 flex-1 break-words text-2xl font-bold leading-[30px]">
        {title}
        {number ? (
          <span className="ml-3 font-sans text-sm font-normal text-muted-foreground">{number}</span>
        ) : null}
      </h2>
      <span className="text-callsign text-xl leading-[30px]">{time}</span>
    </header>
  );
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-3 mb-2">
      <Link to={to}>
        <ChevronLeft aria-hidden />
        {children}
      </Link>
    </Button>
  );
}

/** "Red BMW 3 Series 2016", as far as the community's own vehicle fields say. */
function describeVehicle({ values }: CallVehicle): string {
  return ["color", "make", "model", "year"]
    .map((key) => values[key])
    .filter((value) => (typeof value === "string" && value.trim()) || typeof value === "number")
    .join(" ");
}

function Vehicle({ plate, vehicle }: { plate: string; vehicle: CallVehicle | null }) {
  const access = useCad();
  const canLookUp = canUseModule(access, "vehicles");
  const bolos = vehicle?.bolos ?? [];
  const wanted = bolos.length > 0;
  const facts = vehicle
    ? [describeVehicle(vehicle), vehicle.ownerName ? `owner ${vehicle.ownerName}` : null].filter(Boolean).join(", ")
    : canLookUp
      ? "Not registered."
      : null;

  return (
    <div
      role={wanted ? "alert" : undefined}
      className={cn("mt-4 flex flex-wrap items-center gap-x-3.5 gap-y-2", wanted && "rounded-lg bg-destructive-solid/40 px-3.5 py-2.5")}
    >
      <span className="text-callsign rounded bg-foreground px-2 text-base leading-7 text-background">
        <span className="sr-only">Plate </span>
        {plate}
      </span>
      <div className="min-w-0 flex-1 basis-48">
        {bolos.map((bolo) => (
          <div key={bolo.id} className="break-words">
            <p className="font-semibold">
              {bolo.characterId && !bolo.vehicleId ? "BOLO on the owner." : "BOLO."} {bolo.title}
            </p>
            {bolo.reason ? <p className="text-[13px] leading-[18px]">{bolo.reason}</p> : null}
          </div>
        ))}
        {facts ? (
          <p className={cn("break-words text-[13px] leading-[18px]", !wanted && "text-muted-foreground")}>
            {vehicle && canSeeRecords(access) ? (
              <Link
                to={paths.vehicle(vehicle.id)}
                className="rounded underline decoration-muted-foreground/60 underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                {facts}
              </Link>
            ) : (
              facts
            )}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function AssignedUnits({ call, units }: { call: CallRow; units: UnitSummary[] }) {
  const access = useCad();
  const runs = canRunBoard(access);
  const { groups } = useBoardUnits();
  const { canControl, isOwn, send, takeOff } = useUnitActions();

  const others = groups
    .flatMap((group) => group.units)
    .filter((unit) => unit.assignedCallId !== call.id);
  const own = others.find((unit) => isOwn(unit) && canControl(unit));

  return (
    <section aria-label="Units on this call" className="mt-4 flex items-start gap-3">
      {units.length === 0 ? (
        <div className="min-w-0 flex-1 py-1.5">
          <SectionEmpty>No units on this call.</SectionEmpty>
        </div>
      ) : (
        <ul className="flex min-w-0 flex-1 flex-wrap gap-x-5">
          {units.map((unit) => (
            <li key={unit.id} className="flex min-h-8 items-center gap-1.5" title={unit.memberName}>
              <UnitStatus status={unit.status} name={unitName(unit)} />
              {runs || canControl(unit) ? (
                <IconButton
                  size="xs"
                  className="text-muted-foreground hover:text-foreground"
                  label={`Take ${unitName(unit)} off this call`}
                  onClick={() => takeOff(unit, call.id)}
                >
                  <X />
                </IconButton>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {runs ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm" disabled={others.length === 0}>
              {others.length === 0 && units.length === 0 ? "No units on duty" : "Add unit"}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] max-w-[calc(100vw-2rem)] overflow-y-auto"
          >
            {others.map((unit) => (
              <DropdownMenuItem
                key={unit.id}
                textValue={unitName(unit)}
                className="grid grid-cols-[4rem_minmax(6rem,1fr)_auto_2rem]"
                onSelect={() => send(unit, call.id)}
              >
                <span className="text-callsign truncate">{unit.callsign}</span>
                <span className="truncate">{unit.memberName}</span>
                <UnitStatus status={unit.status} />
                <span className="text-right tabular-nums text-muted-foreground">
                  {unit.assignedCallNumber !== null ? `#${unit.assignedCallNumber}` : null}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : own ? (
        <Button variant="secondary" size="sm" onClick={() => send(own, call.id)}>
          Go to this call
        </Button>
      ) : null}
    </section>
  );
}

function Notes({ notes, open }: { notes: CallNote[] | undefined; open: boolean }) {
  // The API sends the newest first.
  const ordered = [...(notes ?? [])].reverse();
  const last = ordered.at(-1)?.id;

  // A new note scrolls into view, but opening a call starts at its top.
  const lastRow = useRef<HTMLLIElement>(null);
  const seen = useRef<string | undefined>(undefined);
  const loaded = notes !== undefined;
  const wasLoaded = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    if (wasLoaded.current && last && last !== seen.current) {
      lastRow.current?.scrollIntoView({ block: "nearest" });
    }
    wasLoaded.current = true;
    seen.current = last;
  }, [loaded, last]);

  return (
    <section aria-label="Notes" className="mt-3.5 border-t border-border pt-3">
      {!notes ? null : ordered.length === 0 ? (
        <SectionEmpty>No notes.</SectionEmpty>
      ) : (
        <ol className="space-y-[7px]">
          {ordered.map((note) => (
            <li
              key={note.id}
              ref={note.id === last ? lastRow : undefined}
              className={cn("grid gap-x-2", open ? "grid-cols-[3.5rem_minmax(0,1fr)]" : "grid-cols-[auto_minmax(0,1fr)]")}
            >
              <time dateTime={note.createdAt} title={formatDateTime(note.createdAt)} className="text-muted-foreground">
                {open ? <Elapsed since={note.createdAt} /> : formatDateTime(note.createdAt)}
              </time>
              <p className="whitespace-pre-wrap break-words">
                {note.body}{" "}
                <span className="text-muted-foreground">{note.authorName ?? "Former member"}</span>
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function NoteBox({ callId }: { callId: string }) {
  const { toast } = useToast();
  const refresh = useRefreshBoard();
  const [body, setBody] = useState("");
  const add = useMutation({
    mutationFn: (text: string) => api.addCallNote(callId, text),
    onSuccess: refresh,
    onError: (error, text) => {
      setBody((current) => current || text);
      toast({ title: errorMessage(error), variant: "destructive" });
    }
  });

  return (
    <form
      className="min-w-0 flex-1 basis-56"
      onSubmit={(event) => {
        event.preventDefault();
        const text = body.trim();
        if (!text) return;
        // Ready for the next one right away.
        setBody("");
        add.mutate(text);
      }}
    >
      <Input
        aria-label="Add a note"
        placeholder="Add a note"
        value={body}
        onChange={(event) => setBody(event.target.value)}
        maxLength={2000}
        autoComplete="off"
        enterKeyHint="send"
      />
    </form>
  );
}
