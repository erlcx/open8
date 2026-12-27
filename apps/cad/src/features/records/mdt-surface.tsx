import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { cn, EmptyState, PersonAvatar, ErrorState, Input, Kbd, LoadingState } from "@open8/ui";
import type { LivePlayer, LiveVehicle } from "@open8/types";

import { api, type SearchResults } from "../../lib/api";
import type { SurfaceProps } from "../../lib/surfaces";
import { errorMessage } from "@open8/api-client";
import { useDebounced } from "../../lib/use-debounced";
import { useLiveState } from "../workspace/live-state";
import { useWorkspace } from "../workspace/workspace-context";
import { openCivilian } from "./civilians-surface";
import { openVehicle } from "./vehicles-surface";
import { openBolo } from "./bolos-surface";
import { openRecordDetail } from "./records-surface";
import { formatDate } from "../../lib/dates";
import { PanelRow } from "../workspace/section";
import { DangerBadge, recordStatusLabel } from "./shared";

/** One row in the flat result list — every group is built from these. */
interface ResultItem {
  key: string;
  primary: string | null;
  /** A plate, set in the callsign style. */
  isPlate?: boolean;
  secondary?: string | null;
  /** Needs a second look before anyone walks up to it. */
  danger?: string | null;
  /** The record's status, when it's nothing to worry about. */
  status?: string | null;
  imageUrl?: string | null;
  onOpen?: () => void;
}

interface ResultGroup {
  title: string;
  items: ResultItem[];
}

/**
 * The MDT unified search: bound to the Top Bar global search, it queries
 * across characters, vehicles, law-enforcement records, and BOLOs (each group
 * permission-filtered server-side) and adds a complementary live in-game group from
 * the shared SSE feed. Results launch the matching record panel surface.
 *
 * The list is keyboard-driven: arrows move through every openable row and Enter
 * opens the highlighted one, so a plate can be run without leaving the field.
 */
/** "expires in 3h" / "expires 12 Mar", or null for a BOLO with no end date. */
function boloExpiry(expiresAt: string | null): string | null {
  if (!expiresAt) return null;
  const at = new Date(expiresAt);
  const hours = (at.getTime() - Date.now()) / 3_600_000;
  if (hours < 1) return "expires within the hour";
  if (hours < 24) return `expires in ${Math.round(hours)}h`;
  return `expires ${formatDate(expiresAt)}`;
}

export function MdtSurface({ access }: SurfaceProps) {
  const ws = useWorkspace();
  const { search, setSearch } = ws;
  const debounced = useDebounced(search.trim());

  const results = useQuery({
    queryKey: ["cad", "search", debounced],
    queryFn: () => api.search(debounced),
    enabled: debounced.length > 0,
    // Keeps the previous results on screen while the next query resolves.
    placeholderData: keepPreviousData
  });

  const live = useLiveMatches(debounced);

  const groups = useMemo<ResultGroup[]>(() => {
    const data = results.data;
    if (!data) return [];
    return buildGroups(data, live, {
      openCivilian: (id, name) => openCivilian(ws, access, id, name),
      openVehicle: (id, plate) => openVehicle(ws, access, id, plate),
      openBolo: (id, title) => openBolo(ws, access, id, title),
      openRecord: (type, id, name) => openRecordDetail(ws, access, type, id, name)
    });
  }, [results.data, live, ws, access]);

  // The flat list of openable rows, in visual order — what the arrow keys walk.
  const openable = useMemo(
    () => groups.flatMap((group) => group.items.filter((item) => item.onOpen)),
    [groups]
  );
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  // Defaults to the first result so Enter always does the obvious thing.
  const activeIndex = Math.max(0, openable.findIndex((item) => item.key === pickedKey));
  const activeKey = openable[activeIndex]?.key ?? null;

  // New results start from the top. Live updates rebuild the rows too, but must not
  // move the highlight under the operator.
  useEffect(() => setPickedKey(null), [results.data]);

  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!activeKey) return;
    listRef.current
      ?.querySelector(`[data-result-key="${CSS.escape(activeKey)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeKey]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (openable.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = (activeIndex + step + openable.length) % openable.length;
      setPickedKey(openable[next].key);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      openable[activeIndex].onOpen?.();
    }
  };

  const total = groups.reduce((sum, group) => sum + group.items.length, 0);

  return (
    <div className="flex h-full flex-col">
      <div className="px-4 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Maria Alvarez or XFL809"
            className="h-9 pl-8 pr-16"
            aria-label="MDT search"
            autoFocus
          />
          {openable.length > 0 ? (
            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">
              <Kbd>↵</Kbd>
            </span>
          ) : null}
        </div>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-auto">
        {debounced.length === 0 ? (
          <EmptyState
            title="Look someone up"
            description="Search by name, plate or BOLO."
          />
        ) : results.isPending ? (
          <LoadingState label="Searching…" />
        ) : results.isError ? (
          <ErrorState
            title="Search failed"
            description={errorMessage(results.error)}
            onRetry={() => void results.refetch()}
          />
        ) : total === 0 ? (
          <EmptyState
            title="No matches"
            description="Try part of the name or plate."
          />
        ) : (
          <div className="pb-2">
            {groups.map((group) => (
              <Group key={group.title} title={group.title}>
                {group.items.map((item) => (
                  <ResultRow key={item.key} item={item} active={item.key === activeKey} />
                ))}
              </Group>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Build every result group from one search response plus the live feed. */
function buildGroups(
  data: SearchResults,
  live: { players: LivePlayer[]; vehicles: LiveVehicle[] },
  open: {
    openCivilian: (id: string, name: string) => void;
    openVehicle: (id: string, plate: string) => void;
    openBolo: (id: string, title: string) => void;
    openRecord: (type: "warrant" | "citation" | "arrest", id: string, name: string) => void;
  }
): ResultGroup[] {
  // The live rows and the record rows come back in the same response, so a player
  // in-game can be matched to their registered character (by Roblox id) and a
  // spawned vehicle to its registration (by plate) — which is exactly the jump an
  // officer wants when they see a name on the street.
  const characterByRoblox = new Map(
    data.characters
      .filter((row) => row.ownerRobloxUserId)
      .map((row) => [row.ownerRobloxUserId as string, row])
  );
  const vehicleByPlate = new Map(
    data.vehicles.map((row) => [row.plate.trim().toUpperCase(), row])
  );

  const groups: ResultGroup[] = [
    {
      title: "BOLOs",
      items: data.bolos.map((row) => ({
        key: `bolo:${row.id}`,
        primary: row.title,
        // Search only surfaces live BOLOs, so the useful second line is the subject
        // plus how long this one has left before it lapses on its own.
        secondary: [row.type === "person" ? row.characterName : row.vehiclePlate, boloExpiry(row.expiresAt)]
          .filter(Boolean)
          .join(", "),
        danger: "BOLO",
        onOpen: () => open.openBolo(row.id, row.title)
      }))
    },
    {
      title: "Civilians",
      items: data.characters.map((row) => ({
        key: `civ:${row.id}`,
        primary: row.displayName,
        secondary: row.ownerName,
        danger: row.hasBolo ? "BOLO" : null,
        // The civilians panel shows this person's ID photo; the MDT dropped it.
        imageUrl: row.idPhotoUrl,
        onOpen: () => open.openCivilian(row.id, row.displayName)
      }))
    },
    {
      title: "Vehicles",
      items: data.vehicles.map((row) => ({
        key: `veh:${row.id}`,
        primary: row.plate,
        isPlate: true,
        secondary: row.characterName,
        danger: row.hasBolo ? "BOLO" : null,
        onOpen: () => open.openVehicle(row.id, row.plate)
      }))
    },
    {
      title: "Warrants",
      items: data.warrants.map((row) => ({
        key: `war:${row.id}`,
        primary: row.characterName,
        secondary: formatDate(row.occurredAt),
        danger: row.status === "active" ? "Active" : null,
        status: row.status && row.status !== "active" ? recordStatusLabel(row.status) : null,
        onOpen: () => open.openRecord("warrant", row.id, row.characterName)
      }))
    },
    {
      title: "Citations",
      items: data.citations.map((row) => ({
        key: `cit:${row.id}`,
        primary: row.characterName,
        secondary: formatDate(row.occurredAt),
        status: row.status ? recordStatusLabel(row.status) : null,
        onOpen: () => open.openRecord("citation", row.id, row.characterName)
      }))
    },
    {
      title: "Arrest records",
      items: data.arrests.map((row) => ({
        key: `arr:${row.id}`,
        primary: row.characterName,
        secondary: formatDate(row.occurredAt),
        onOpen: () => open.openRecord("arrest", row.id, row.characterName)
      }))
    },
    {
      // Complementary live-game matches — informational, clearly distinct, but no
      // longer dead: a live row that maps onto a record opens that record.
      title: "In the game now",
      items: [
        ...live.players.map((player) => {
          const character = characterByRoblox.get(player.robloxId);
          return {
            key: `live-player:${player.robloxId}`,
            primary: player.name,
            imageUrl: character?.idPhotoUrl ?? null,
            secondary: [
              player.team,
              player.location?.street,
              player.location?.postal ? `postal ${player.location.postal}` : null,
              character ? `plays ${character.displayName}` : null
            ]
              .filter(Boolean)
              .join(", "),
            onOpen: character
              ? () => open.openCivilian(character.id, character.displayName)
              : undefined
          };
        }),
        ...live.vehicles.map((vehicle) => {
          const registered = vehicleByPlate.get(vehicle.plate.trim().toUpperCase());
          return {
            key: `live-vehicle:${vehicle.plate}`,
            primary: vehicle.plate,
            isPlate: true,
            secondary: [
              `${vehicle.name}, driven by ${vehicle.owner}`,
              registered ? `registered to ${registered.characterName}` : "not registered"
            ].join(", "),
            onOpen: registered ? () => open.openVehicle(registered.id, registered.plate) : undefined
          };
        })
      ]
    }
  ];

  return groups.filter((group) => group.items.length > 0);
}

/** Filter the single live SSE feed by the query (complementary, non-authoritative). */
function useLiveMatches(query: string): { players: LivePlayer[]; vehicles: LiveVehicle[] } {
  const { state, status } = useLiveState();
  return useMemo(() => {
    if (status !== "live" || !state || !query) {
      return { players: [], vehicles: [] };
    }
    const needle = query.trim().toLowerCase();
    const plateNeedle = query.trim().toUpperCase();
    return {
      players: state.players.filter((player) => player.name.toLowerCase().includes(needle)).slice(0, 8),
      vehicles: state.vehicles
        .filter((vehicle) => vehicle.plate.toUpperCase().includes(plateNeedle))
        .slice(0, 8)
    };
  }, [state, status, query]);
}

function Group({ title, children }: { title: string; children: ReactNode[] }) {
  return (
    <section>
      <h3 className="px-4 pb-1 pt-3 font-sans text-label">
        {title} {children.length}
      </h3>
      <ul>{children}</ul>
    </section>
  );
}

function ResultRow({ item, active }: { item: ResultItem; active: boolean }) {
  return (
    <li data-result-key={item.key}>
      <PanelRow
        onClick={item.onOpen}
        disabled={!item.onOpen}
        className={cn(active && "bg-accent", !item.onOpen && "hover:bg-transparent")}
      >
        {item.imageUrl !== undefined ? (
          <PersonAvatar name={item.primary ?? ""} src={item.imageUrl} />
        ) : null}
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate font-semibold", item.isPlate && "text-callsign")}>
            {item.primary ?? "Unknown"}
          </span>
          {item.secondary ? (
            <span className="block truncate text-muted-foreground">{item.secondary}</span>
          ) : null}
        </span>
        {item.status ? <span className="text-muted-foreground">{item.status}</span> : null}
        {item.danger ? <DangerBadge>{item.danger}</DangerBadge> : null}
      </PanelRow>
    </li>
  );
}
