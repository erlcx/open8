import { useRef, useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button, Input } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { api, type CallRow } from "../../lib/api";
import { useCallPriorities } from "../../lib/cad-options";
import { PrioritySquare } from "../dispatch/shared";
import { CallTypeInput } from "./call-type-input";
import { useRefreshBoard } from "./use-board-actions";

/** A new call, typed in at the top of the list. Enter creates it, Escape closes it. */
export function NewCallRow({
  onCreated,
  onClose
}: {
  onCreated: (call: CallRow) => void;
  onClose: () => void;
}) {
  const refresh = useRefreshBoard();
  const priorities = useCallPriorities();
  const typeRef = useRef<HTMLInputElement>(null);
  const [type, setType] = useState("");
  const [place, setPlace] = useState("");
  const [postal, setPostal] = useState("");
  const [plate, setPlate] = useState("");
  const [note, setNote] = useState("");
  const [priority, setPriority] = useState(
    () => (priorities.offered.find((option) => option.isDefault) ?? priorities.offered[0]).key
  );
  const [typeMissing, setTypeMissing] = useState(false);

  const create = useMutation({
    mutationFn: () =>
      api.createCall({
        type: type.trim(),
        priority,
        description: note.trim(),
        location: place.trim() || null,
        postal: postal.trim() || null,
        plate: plate.trim() || null
      }),
    onSuccess: (call) => {
      refresh();
      onCreated(call);
    }
  });

  return (
    <form
      aria-label="New call"
      noValidate
      className="grid grid-cols-6 gap-x-3 gap-y-2 rounded-lg bg-card p-3 [@container(min-width:34rem)]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)_4.5rem_6.5rem]"
      onSubmit={(event) => {
        event.preventDefault();
        if (create.isPending) return;
        if (!type.trim()) {
          setTypeMissing(true);
          typeRef.current?.focus();
          return;
        }
        create.mutate();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <Labelled label="Type" className="col-span-6 [@container(min-width:34rem)]:col-span-1">
        <CallTypeInput
          ref={typeRef}
          autoFocus
          aria-required
          aria-invalid={typeMissing}
          value={type}
          onValueChange={(value) => {
            setType(value);
            setTypeMissing(false);
          }}
          placeholder="Shots fired"
        />
      </Labelled>
      <Labelled label="Place" className="col-span-6 [@container(min-width:34rem)]:col-span-1">
        <Input
          value={place}
          onChange={(event) => setPlace(event.target.value)}
          placeholder="Liberty Gas, Freedom Avenue"
          maxLength={240}
          autoComplete="off"
        />
      </Labelled>
      <Labelled label="Postal" className="col-span-3 [@container(min-width:34rem)]:col-span-1">
        <Input
          value={postal}
          onChange={(event) => setPostal(event.target.value)}
          placeholder="218"
          maxLength={40}
          autoComplete="off"
        />
      </Labelled>
      <Labelled label="Plate" className="col-span-3 [@container(min-width:34rem)]:col-span-1">
        <Input
          value={plate}
          onChange={(event) => setPlate(event.target.value.toUpperCase())}
          placeholder="XFL809"
          maxLength={20}
          autoComplete="off"
        />
      </Labelled>

      <div className="col-span-full flex flex-wrap items-end gap-3">
        <fieldset
          onKeyDown={(event) => {
            const picked = /^[1-9]$/.test(event.key) ? priorities.offered[Number(event.key) - 1] : undefined;
            if (!picked) return;
            event.preventDefault();
            setPriority(picked.key);
            event.currentTarget.querySelector<HTMLInputElement>(`[value="${CSS.escape(picked.key)}"]`)?.focus();
          }}
        >
          <legend className="text-label mb-1">Priority</legend>
          <div className="flex gap-1">
            {priorities.offered.map(({ key }) => (
              <label
                key={key}
                className="flex size-9 cursor-pointer items-center justify-center rounded hover:bg-accent has-[:checked]:bg-accent has-[:checked]:outline has-[:checked]:outline-1 has-[:checked]:outline-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
              >
                <input
                  type="radio"
                  name="priority"
                  value={key}
                  checked={priority === key}
                  onChange={() => setPriority(key)}
                  className="sr-only"
                />
                <PrioritySquare priority={key} />
              </label>
            ))}
          </div>
        </fieldset>
        <Labelled label="Note" className="min-w-40 flex-1">
          <Input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Caller heard three shots"
            maxLength={2000}
            autoComplete="off"
          />
        </Labelled>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending}>
            Create call
          </Button>
        </div>
      </div>

      {typeMissing || create.isError ? (
        <p role="alert" className="col-span-full text-sm text-destructive">
          {typeMissing ? "Say what the call is about." : errorMessage(create.error)}
        </p>
      ) : null}
    </form>
  );
}

function Labelled({
  label,
  className,
  children
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={className}>
      <span className="text-label mb-1 block">{label}</span>
      {children}
    </label>
  );
}
