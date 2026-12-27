import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { cn, ErrorState, Input, Kbd, PersonAvatar } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { canSeeBoard } from "../../lib/access";
import { api, type Call, type LiveServerState, type SearchResults } from "../../lib/api";
import { formatDate } from "../../lib/dates";
import { paths } from "../../lib/paths";
import { openCallsQuery } from "../../lib/query";
import { useShortcuts } from "../../lib/shortcuts";
import { useDebounced } from "../../lib/use-debounced";
import { TrafficStopButton } from "../duty/traffic-stop-dialog";
import { useLiveState } from "../live/live-state";
import { recordTypes } from "../records/record-types";
import { recordStatusLabel } from "../records/shared";
import { useCad } from "../shell/cad-context";
import { LookupAnswer } from "./lookup-answer";
import { useLookup, useRecentLookups, type Lookup, type LookupSubject } from "./use-lookup";

/**
 * One box for a plate, a name or a call number, and the answer under it. An exact plate or
 * name answers straight away; anything else lists what matches first.
 */
export function LookupPanel({
  lookup: shared,
  autoFocus = false,
  onLeave
}: {
  /** From `useLookup`, when something else on the screen looks things up here too. */
  lookup?: Lookup;
  autoFocus?: boolean;
  /** Called when a result opens a page. */
  onLeave?: () => void;
}) {
  const own = useLookup();
  const lookup = shared ?? own;
  const { query, picked } = lookup;
  const access = useCad();
  const navigate = useNavigate();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useShortcuts({
    "/": () => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  });

  const debounced = useDebounced(query.trim());
  const callNumber = canSeeBoard(access) ? parseCallNumber(debounced) : null;
  const term = debounced.startsWith("#") ? "" : debounced;
  const results = useQuery({
    queryKey: ["cad", "search", term],
    queryFn: () => api.search(term),
    enabled: term.length > 0 && !picked,
    // The last results stay up while the next ones load.
    placeholderData: keepPreviousData
  });
  const openCalls = useQuery({ ...openCallsQuery(), enabled: callNumber !== null });

  // Typed ahead of the results: they aren't an answer to this yet.
  const settled = query.trim() === debounced && results.data?.query === term;
  const subject = picked ?? (settled && results.data ? exactMatch(results.data, term) : null);

  const { state, status } = useLiveState();
  const live = status === "live" ? state : null;
  const groups = useMemo(() => {
    const open = (path: string) => () => {
      navigate(path);
      onLeave?.();
    };
    return [
      callNumber === null ? null : callGroup(callNumber, openCalls.data, open),
      ...(term && results.data ? resultGroups(results.data, lookup, open) : []),
      term && results.data ? liveGroup(term, live, results.data, lookup) : null
    ].filter((group): group is ResultGroup => group !== null && group.rows.length > 0);
    // `lookup` and `onLeave` are new on every render, and only ever do the same thing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callNumber, openCalls.data, term, results.data, live, navigate]);

  const rows = groups.flatMap((group) => group.rows.filter((row) => row.onPick));
  const [activeKey, setActiveKey] = useState<string | null>(null);
  // Enter does the obvious thing: the first result, until the arrows say otherwise.
  const active = rows.find((row) => row.key === activeKey) ?? rows[0];
  useEffect(() => setActiveKey(null), [term]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape" && query && !onLeave) {
      lookup.search("");
      return;
    }
    if (subject || !active) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = rows[(rows.indexOf(active) + step + rows.length) % rows.length];
      setActiveKey(next.key);
      document.getElementById(`${listId}-${next.key}`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && query.trim() === debounced) {
      event.preventDefault();
      active.onPick?.();
    }
  };

  // Out on the road, but not on file.
  const unregistered = groups
    .flatMap((group) => group.rows)
    .find((row) => row.isPlate && !row.onPick && samePlate(row.title, term));
  const listing = !subject && groups.length > 0;

  return (
    <div className="space-y-3">
      <div className="relative">
        <Input
          ref={inputRef}
          value={query}
          onChange={(event) => lookup.search(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="XFL809 or Tariq Okafor"
          aria-label={canSeeBoard(access) ? "Look up a plate, name or call" : "Look up a plate or name"}
          role="combobox"
          aria-expanded={listing}
          aria-controls={listId}
          aria-activedescendant={listing && active ? `${listId}-${active.key}` : undefined}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          autoFocus={autoFocus}
          className="h-[42px] pr-10 font-display text-[17px] font-bold placeholder:font-sans placeholder:text-sm placeholder:font-normal"
        />
        <Kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2">/</Kbd>
      </div>

      {subject ? (
        <LookupAnswer key={subject.id} subject={subject} onShow={lookup.show} onLeave={onLeave} />
      ) : !query.trim() ? (
        <Recent onShow={lookup.show} />
      ) : results.isError ? (
        <ErrorState
          title="Couldn't search"
          description={errorMessage(results.error)}
          onRetry={() => void results.refetch()}
        />
      ) : listing ? (
        <>
          <div id={listId} role="listbox" aria-label="Matches" className="-mx-2">
            {groups.map((group) => (
              <div key={group.title} role="group" aria-label={group.title}>
                <p aria-hidden className="px-2 pb-1 pt-2 text-label">
                  {group.title}
                </p>
                {group.rows.map((row) => (
                  <Row
                    key={row.key}
                    id={`${listId}-${row.key}`}
                    row={row}
                    active={row.key === active?.key}
                  />
                ))}
              </div>
            ))}
          </div>
          {unregistered ? <TrafficStopButton plate={unregistered.title} /> : null}
        </>
      ) : settled || (term === "" && query.trim() === debounced) ? (
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">Nothing on file for "{debounced}".</p>
          {looksLikePlate(term) ? <TrafficStopButton plate={term.toUpperCase()} /> : null}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Searching…</p>
      )}
    </div>
  );
}

function Recent({ onShow }: { onShow: (subject: LookupSubject) => void }) {
  const recent = useRecentLookups();
  if (recent.length === 0) return null;
  return (
    <div>
      <h3 className="font-sans text-label">Recent</h3>
      <ul className="-mx-2 mt-1">
        {recent.map((subject) => (
          <li key={subject.id}>
            <button
              type="button"
              onClick={() => onShow(subject)}
              className={cn(
                "flex min-h-9 w-full items-center rounded px-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                subject.type === "vehicle" ? "text-callsign" : "font-semibold"
              )}
            >
              <span className="truncate">{subject.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// --- the list of matches ------------------------------------------------------------

interface ResultRow {
  key: string;
  title: string;
  isPlate?: boolean;
  detail?: string | null;
  /** Something to know before walking up to them. */
  danger?: string | null;
  photoUrl?: string | null;
  /** Absent when there is nothing on file to open. */
  onPick?: () => void;
}

interface ResultGroup {
  title: string;
  rows: ResultRow[];
}

function Row({ id, row, active }: { id: string; row: ResultRow; active: boolean }) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      aria-disabled={!row.onPick}
      onClick={row.onPick}
      className={cn(
        "flex min-h-11 items-center gap-3 rounded px-2 py-1 text-sm",
        row.onPick && "cursor-pointer hover:bg-accent",
        active && "bg-accent"
      )}
    >
      {row.photoUrl !== undefined ? <PersonAvatar name={row.title} src={row.photoUrl} /> : null}
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate", row.isPlate ? "text-callsign" : "font-semibold")}>
          {row.title}
        </span>
        {row.detail ? (
          <span className="block truncate text-[13px] leading-[18px] text-muted-foreground">
            {row.detail}
          </span>
        ) : null}
      </span>
      {row.danger ? (
        <span className="shrink-0 rounded bg-destructive-solid px-1.5 text-[13px] font-bold text-destructive-foreground">
          {row.danger}
        </span>
      ) : null}
    </div>
  );
}

const samePlate = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/** "12" and "#12". */
function parseCallNumber(text: string): number | null {
  const match = /^#?(\d{1,6})$/.exec(text);
  return match ? Number(match[1]) : null;
}

const looksLikePlate = (text: string) => /^[a-z0-9-]{2,8}$/i.test(text);

/** The one vehicle or person with exactly this plate or name. Namesakes have to be picked. */
function exactMatch(results: SearchResults, term: string): LookupSubject | null {
  if (!term) return null;
  const vehicle = results.vehicles.find((entry) => samePlate(entry.plate, term));
  if (vehicle) return { type: "vehicle", id: vehicle.id, label: vehicle.plate };
  const people = results.characters.filter(
    (entry) => entry.displayName.trim().toLowerCase() === term.toLowerCase()
  );
  return people.length === 1
    ? { type: "person", id: people[0].id, label: people[0].displayName }
    : null;
}

type OpenPage = (path: string) => () => void;

function callGroup(callNumber: number, calls: Call[] | undefined, open: OpenPage): ResultGroup {
  const call = calls?.find((entry) => entry.callNumber === callNumber);
  return {
    title: "Call",
    rows: [
      {
        key: `call-${callNumber}`,
        title: call ? `#${callNumber} ${call.type}` : `Call #${callNumber}`,
        detail: call?.location,
        onPick: open(paths.call(callNumber))
      }
    ]
  };
}

function resultGroups(results: SearchResults, lookup: Lookup, open: OpenPage): ResultGroup[] {
  // Warrants, citations and arrests are found by name, so they are in the person's own
  // answer. They only need rows here for someone who can't look people up.
  const records = results.characters.length
    ? []
    : [...results.warrants, ...results.arrests, ...results.citations];
  return [
    {
      title: "BOLOs",
      rows: results.bolos.map((bolo) => ({
        key: `bolo-${bolo.id}`,
        title: bolo.title,
        detail: bolo.characterName ?? bolo.vehiclePlate,
        danger: "BOLO",
        onPick: open(paths.bolo(bolo.id))
      }))
    },
    {
      title: "People",
      rows: results.characters.map((person) => ({
        key: `person-${person.id}`,
        title: person.displayName,
        detail: `Played by ${person.ownerName}`,
        danger: person.hasBolo
          ? "BOLO"
          : results.warrants.some((entry) => entry.characterId === person.id && entry.status === "active")
            ? "Warrant"
            : null,
        photoUrl: person.idPhotoUrl,
        onPick: () => lookup.show({ type: "person", id: person.id, label: person.displayName })
      }))
    },
    {
      title: "Vehicles",
      rows: results.vehicles.map((vehicle) => ({
        key: `vehicle-${vehicle.id}`,
        title: vehicle.plate,
        isPlate: true,
        detail: vehicle.characterName,
        danger: vehicle.hasBolo ? "BOLO" : null,
        onPick: () => lookup.show({ type: "vehicle", id: vehicle.id, label: vehicle.plate })
      }))
    },
    {
      title: "Records",
      rows: records.map((record) => {
        const active = record.recordType === "warrant" && record.status === "active";
        return {
          key: `record-${record.id}`,
          title: record.characterName,
          detail: [
            recordTypes[record.recordType].noun,
            formatDate(record.occurredAt),
            record.status && !active ? recordStatusLabel(record.status) : null
          ]
            .filter(Boolean)
            .join(", "),
          danger: active ? "Active warrant" : null,
          onPick: open(paths.record(record.recordType, record.id))
        };
      })
    }
  ];
}

const LIVE_LIMIT = 6;

/** Who and what is on the server right now, leading to their file when they have one. */
function liveGroup(
  term: string,
  live: LiveServerState | null,
  results: SearchResults,
  lookup: Lookup
): ResultGroup | null {
  if (!live) return null;
  const needle = term.toLowerCase();
  const players = live.players
    .filter((player) => player.name.toLowerCase().includes(needle))
    .slice(0, LIVE_LIMIT)
    .map((player): ResultRow => {
      const person = results.characters.find((entry) => entry.ownerRobloxUserId === player.robloxId);
      const { street, postal } = player.location ?? {};
      return {
        key: `player-${player.robloxId}`,
        title: player.name,
        detail: [
          player.team,
          street,
          postal ? `postal ${postal}` : null,
          person ? `plays ${person.displayName}` : null
        ]
          .filter(Boolean)
          .join(", "),
        onPick: person
          ? () => lookup.show({ type: "person", id: person.id, label: person.displayName })
          : undefined
      };
    });
  const vehicles = live.vehicles
    .filter((vehicle) => vehicle.plate.toLowerCase().includes(needle))
    .slice(0, LIVE_LIMIT)
    .map((vehicle): ResultRow => {
      const registered = results.vehicles.find((entry) => samePlate(entry.plate, vehicle.plate));
      return {
        key: `live-${vehicle.plate}-${vehicle.owner}`,
        title: vehicle.plate,
        isPlate: true,
        detail: `${[vehicle.colorName, vehicle.name].filter(Boolean).join(" ")}, driven by ${vehicle.owner}${registered ? "" : ", not registered"}`,
        onPick: registered
          ? () => lookup.show({ type: "vehicle", id: registered.id, label: registered.plate })
          : undefined
      };
    });
  return { title: "In the game now", rows: [...players, ...vehicles] };
}
