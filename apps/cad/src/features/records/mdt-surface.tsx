import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Car, Contact, Fingerprint, Gavel, Radio, ReceiptText, Search, Siren } from "lucide-react";
import { Badge, EmptyState, EntityIcon, ErrorState, Input, Kbd, LoadingState } from "@open8/ui";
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
import { recordStatusLabel } from "./shared";

/** One row in the flat result list — every group is built from these. */
interface ResultItem {
  key: string;
  primary: string | null;
  primaryMono?: boolean;
  secondary?: string | null;
  badge?: { label: string; variant: "neutral" | "success" | "warning" | "destructive" | "info" } | null;
  imageUrl?: string | null;
  onOpen?: () => void;
}

const BOLO_BADGE = { label: "BOLO", variant: "destructive" } as const;

interface ResultGroup {
  title: string;
  icon: ReactNode;
  muted?: boolean;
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
  return `expires ${at.toLocaleDateString()}`;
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
      <div className="border-b border-border p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="John Doe, ABC-123, 1955 Maple…"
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
            icon={<Search aria-hidden />}
            title="Search the database"
            description="Find civilians, vehicles, warrants, citations, arrests, and BOLOs. Arrow keys move through results; Enter opens one."
            className="border-0"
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
            icon={<Search aria-hidden />}
            title="No matches"
            description="Nothing in the records or live game matches that search."
            className="border-0"
          />
        ) : (
          <div className="divide-y divide-border">
            {groups.map((group) => (
              <Group key={group.title} title={group.title} icon={group.icon} muted={group.muted}>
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
      icon: <Siren aria-hidden className="size-4" />,
      items: data.bolos.map((row) => ({
        key: `bolo:${row.id}`,
        primary: row.title,
        // Search only surfaces live BOLOs, so the useful second line is the subject
        // plus how long this one has left before it lapses on its own.
        secondary: [row.type === "person" ? row.characterName : row.vehiclePlate, boloExpiry(row.expiresAt)]
          .filter(Boolean)
          .join(" · "),
        badge: BOLO_BADGE,
        onOpen: () => open.openBolo(row.id, row.title)
      }))
    },
    {
      title: "Civilians",
      icon: <Contact aria-hidden className="size-4" />,
      items: data.characters.map((row) => ({
        key: `civ:${row.id}`,
        primary: row.displayName,
        secondary: row.ownerName,
        badge: row.hasBolo ? BOLO_BADGE : null,
        // The civilians panel shows this person's ID photo; the MDT dropped it.
        imageUrl: row.idPhotoUrl,
        onOpen: () => open.openCivilian(row.id, row.displayName)
      }))
    },
    {
      title: "Vehicles",
      icon: <Car aria-hidden className="size-4" />,
      items: data.vehicles.map((row) => ({
        key: `veh:${row.id}`,
        primary: row.plate,
        primaryMono: true,
        secondary: row.characterName,
        badge: row.hasBolo ? BOLO_BADGE : null,
        onOpen: () => open.openVehicle(row.id, row.plate)
      }))
    },
    {
      title: "Warrants",
      icon: <Gavel aria-hidden className="size-4" />,
      items: data.warrants.map((row) => ({
        key: `war:${row.id}`,
        primary: row.characterName,
        secondary: new Date(row.occurredAt).toLocaleDateString(),
        badge: row.status ? { label: recordStatusLabel(row.status), variant: "neutral" as const } : null,
        onOpen: () => open.openRecord("warrant", row.id, row.characterName)
      }))
    },
    {
      title: "Citations",
      icon: <ReceiptText aria-hidden className="size-4" />,
      items: data.citations.map((row) => ({
        key: `cit:${row.id}`,
        primary: row.characterName,
        secondary: new Date(row.occurredAt).toLocaleDateString(),
        badge: row.status ? { label: recordStatusLabel(row.status), variant: "neutral" as const } : null,
        onOpen: () => open.openRecord("citation", row.id, row.characterName)
      }))
    },
    {
      title: "Arrest records",
      icon: <Fingerprint aria-hidden className="size-4" />,
      items: data.arrests.map((row) => ({
        key: `arr:${row.id}`,
        primary: row.characterName,
        secondary: new Date(row.occurredAt).toLocaleDateString(),
        onOpen: () => open.openRecord("arrest", row.id, row.characterName)
      }))
    },
    {
      // Complementary live-game matches — informational, clearly distinct, but no
      // longer dead: a live row that maps onto a record opens that record.
      title: "In-game now",
      icon: <Radio aria-hidden className="size-4" />,
      muted: true,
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
              player.location?.postal ? `Postal ${player.location.postal}` : null,
              character ? `Registered as ${character.displayName}` : null
            ]
              .filter(Boolean)
              .join(" · "),
            badge: { label: "Live", variant: "success" as const },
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
            primaryMono: true,
            secondary: [
              `${vehicle.name} · driver ${vehicle.owner}`,
              registered ? `Registered to ${registered.characterName}` : "Not registered"
            ].join(" · "),
            badge: { label: "Live", variant: "success" as const },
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

function Group({
  title,
  icon,
  muted,
  children
}: {
  title: string;
  icon: ReactNode;
  muted?: boolean;
  children: ReactNode[];
}) {
  if (children.length === 0) return null;
  return (
    <section>
      <h3 className="flex items-center gap-1.5 px-3 pb-1 pt-3 text-label">
        {icon}
        {title}
        <Badge variant={muted ? "neutral" : "outline"}>{children.length}</Badge>
      </h3>
      <ul>{children}</ul>
    </section>
  );
}

function ResultRow({ item, active }: { item: ResultItem; active: boolean }) {
  const content = (
    <>
      {item.imageUrl !== undefined ? (
        <EntityIcon src={item.imageUrl} alt="" className="size-8 rounded-md" />
      ) : null}
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-sm font-medium ${item.primaryMono ? "font-mono" : ""}`}>
          {item.primary ?? "—"}
        </span>
        {item.secondary ? (
          <span className="block truncate text-xs text-muted-foreground">{item.secondary}</span>
        ) : null}
      </span>
      {item.badge ? <Badge variant={item.badge.variant}>{item.badge.label}</Badge> : null}
    </>
  );

  if (!item.onOpen) {
    return (
      <li data-result-key={item.key} className="flex items-center gap-3 px-3 py-2">
        {content}
      </li>
    );
  }

  return (
    <li data-result-key={item.key}>
      <button
        type="button"
        onClick={item.onOpen}
        className={`flex w-full items-center gap-3 px-3 py-2 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent ${
          active ? "bg-accent" : ""
        }`}
      >
        {content}
      </button>
    </li>
  );
}
