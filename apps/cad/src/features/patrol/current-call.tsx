import { useSession } from "@open8/app-shell";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Input, useToast } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { canRunBoard, canStartOwnCall } from "../../lib/access";
import { api, type CallNote, type UnitSummary } from "../../lib/api";
import { cadKeys, invalidateCall, openCallsQuery } from "../../lib/query";
import { TextLink } from "../../components/section";
import { Elapsed, placeLabel, PrioritySquare, UnitStatus } from "../dispatch/shared";
import { TrafficStopButton } from "../duty/traffic-stop-dialog";
import { useDutyActions } from "../duty/use-duty";
import { vehicleSummary } from "../records/shared";
import { useCad } from "../shell/cad-context";

interface CurrentCallProps {
  unit: UnitSummary;
  /** Look a plate up beside the call. Absent for someone who can't. */
  onLookUp?: (plate: string) => void;
}

/** The call you're on, or how to get one. */
export function CurrentCall({ unit, onLookUp }: CurrentCallProps) {
  const lookUpStopped = (plate: string | null) => {
    if (plate) onLookUp?.(plate);
  };
  return (
    <section aria-label="Your call" className="space-y-3 p-[18px]">
      {unit.assignedCallId ? (
        <CallDetails key={unit.assignedCallId} callId={unit.assignedCallId} unit={unit} onLookUp={onLookUp} />
      ) : (
        <NoCall />
      )}
      <TrafficStopButton onStarted={lookUpStopped} />
    </section>
  );
}

function NoCall() {
  const access = useCad();
  const calls = useQuery(openCallsQuery());
  const canTake = calls.data?.some((call) => call.units.length === 0) ?? false;
  const canStart = canStartOwnCall(access);
  return (
    <p className="text-sm text-muted-foreground">
      No call yet. Dispatch will send you one
      {canTake ? ", or take one below" : canStart ? ", or start a traffic stop" : ""}.
    </p>
  );
}

function CallDetails({
  callId,
  unit,
  onLookUp
}: CurrentCallProps & { callId: string }) {
  const access = useCad();
  const { data: session } = useSession();
  const accountId = session?.account?.id;
  const { leaveCall, closeCall } = useDutyActions();
  const board = useQuery(openCallsQuery());
  const detail = useQuery({ queryKey: cadKeys.call(callId), queryFn: () => api.getCall(callId) });

  // The board has it at once; the notes and the vehicle follow.
  const call = board.data?.find((entry) => entry.id === callId) ?? detail.data?.call;
  if (!call) {
    return <p className="text-sm text-muted-foreground">Loading call #{unit.assignedCallNumber}…</p>;
  }

  const vehicle = detail.data?.vehicle;
  const others = (board.data?.find((entry) => entry.id === callId)?.units ?? []).filter(
    (other) => other.id !== unit.id
  );
  const mayNote = canRunBoard(access) || access.capabilities.canSelfDispatch;
  const place = placeLabel(call);

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-start gap-2.5">
        <PrioritySquare priority={call.priority} />
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-[17px] font-semibold leading-6">
            {call.type}{" "}
            <span className="font-sans text-sm font-normal text-muted-foreground">#{call.callNumber}</span>
          </h2>
          {place ? <p className="break-words">{place}</p> : null}
          {call.plate ? (
            <p className="text-muted-foreground">
              {vehicle ? [vehicleSummary(vehicle.values), vehicle.ownerName].filter(Boolean).join(", ") : null}{" "}
              {onLookUp ? (
                <TextLink onClick={() => onLookUp(call.plate!)} className="text-foreground text-callsign">
                  {call.plate}
                </TextLink>
              ) : (
                <span className="text-foreground text-callsign">{call.plate}</span>
              )}
            </p>
          ) : null}
          {vehicle?.bolos.map((bolo) => (
            <p key={bolo.id} className="font-semibold text-destructive">
              BOLO: {bolo.title}
            </p>
          ))}
          {call.description ? (
            <p className="mt-1 whitespace-pre-wrap break-words">{call.description}</p>
          ) : null}
          {others.length > 0 ? (
            <ul aria-label="Also on this call" className="mt-1 flex flex-wrap gap-x-4">
              {others.map((other) => (
                <li key={other.id} className="flex gap-2">
                  <span className="text-callsign">{other.callsign ?? other.memberName}</span>
                  <UnitStatus status={other.status} className="text-muted-foreground" />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-1">
          <Button
            size="sm"
            variant="secondary"
            loading={leaveCall.isPending}
            onClick={() => leaveCall.mutate({ callId, unitId: unit.id })}
          >
            Clear call
          </Button>
          {/* Leaving a call alone puts it back in the queue, so whoever may can end it here. */}
          {others.length === 0 && (canRunBoard(access) || call.createdByAccountId === accountId) ? (
            <Button
              size="sm"
              variant="ghost"
              loading={closeCall.isPending}
              onClick={() => closeCall.mutate(callId)}
            >
              Close call
            </Button>
          ) : null}
        </div>
      </div>

      {detail.data && detail.data.notes.length > 0 ? <Notes notes={detail.data.notes} /> : null}
      {mayNote ? <AddNote callId={callId} /> : null}
    </div>
  );
}

const LATEST_NOTES = 3;

function Notes({ notes }: { notes: CallNote[] }) {
  const [all, setAll] = useState(false);
  return (
    <div>
      <ul aria-label="Notes" className="space-y-1">
        {(all ? notes : notes.slice(0, LATEST_NOTES)).map((note) => (
          <li key={note.id} className="grid grid-cols-[3.5rem_1fr] gap-x-2">
            <Elapsed since={note.createdAt} className="text-muted-foreground" />
            <span className="min-w-0 break-words">
              {note.body} <span className="text-muted-foreground">{note.authorName}</span>
            </span>
          </li>
        ))}
      </ul>
      {notes.length > LATEST_NOTES ? (
        <Button size="xs" variant="ghost" className="-ml-2 mt-1" onClick={() => setAll(!all)}>
          {all ? "Show fewer notes" : `Show all ${notes.length} notes`}
        </Button>
      ) : null}
    </div>
  );
}

function AddNote({ callId }: { callId: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [body, setBody] = useState("");
  const add = useMutation({
    mutationFn: (text: string) => api.addCallNote(callId, text),
    onSuccess: () => {
      setBody("");
      invalidateCall(queryClient, callId);
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (body.trim() && !add.isPending) add.mutate(body.trim());
      }}
    >
      <Input
        value={body}
        onChange={(event) => setBody(event.target.value)}
        aria-label="Add a note"
        placeholder="Two occupants, driver is cooperative"
        maxLength={2000}
        autoComplete="off"
      />
      <Button type="submit" variant="secondary" loading={add.isPending} disabled={!body.trim()}>
        Add note
      </Button>
    </form>
  );
}
