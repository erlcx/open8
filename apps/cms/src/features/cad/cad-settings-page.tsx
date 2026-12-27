import type { ReactNode } from "react";
import {
  Card,
  CommunityImagePicker,
  ErrorState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  GameMap,
  Input,
  LoadingState,
  PageHeader,
  SaveBar,
  SegmentedControl,
  SegmentedControlItem,
  Stack,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast
} from "@open8/ui";
import {
  builtInUnitStatuses,
  type CadMapCalibration,
  type CadMapConfig,
  type CadMapSource
} from "@open8/types";
import { errorMessage } from "@open8/api-client";

import {
  api,
  type CadModuleSettings,
  type CadSettingsResponse,
  type CadSettingsUpdate
} from "../../lib/api";
import { useCadSettings, useMapPlayers, useUpdateCadSettings } from "../../lib/cad";
import { useDraft } from "../../lib/use-draft";
import { useSearchParamState } from "@open8/app-shell";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { CadOptionsEditor, toInput, toRows, type OptionRow } from "./cad-options-editor";

export function CadSettingsPage() {
  const { viewer } = useCommunityContext();
  const query = useCadSettings({ enabled: viewer.canManageCadSettings });

  return (
    <Stack gap="lg" className="max-w-3xl">
      <PageHeader title="CAD" />
      {!viewer.canManageCadSettings ? (
        <Forbidden description="Your ranks don't let you change the CAD." />
      ) : query.isPending ? (
        <LoadingState label="Loading CAD settings…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <Settings {...query.data} />
      )}
    </Stack>
  );
}

function Section({
  title,
  description,
  children
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <h2 className="text-[17px] font-semibold leading-6">{title}</h2>
      {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** What the CAD has in it. Each switch saves at once, unlike the other tabs. */
function Switches({ settings, catalog }: Pick<CadSettingsResponse, "settings" | "catalog">) {
  const { toast } = useToast();
  const update = useUpdateCadSettings();

  function change(name: string, on: boolean, input: CadSettingsUpdate) {
    update.mutate(input, {
      onSuccess: () => toast({ title: `${name} turned ${on ? "on" : "off"}`, variant: "success" }),
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <Card className="divide-y divide-border">
      {catalog.map(({ key, label, description }) => (
        <SwitchRow
          key={key}
          label={label}
          description={description}
          checked={settings.modules[key]}
          onChange={(on) => change(label, on, { modules: { [key]: on } })}
        />
      ))}
      {settings.modules.fire_ems ? (
        <SwitchRow
          label="Patient care notes"
          description="Fire and EMS can write medical notes on an incident report."
          checked={settings.fireEms.patientCareNotes}
          onChange={(on) => change("Patient care notes", on, { fireEms: { patientCareNotes: on } })}
        />
      ) : null}
    </Card>
  );
}

function SwitchRow({
  label,
  description,
  checked,
  onChange
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 px-5 py-3">
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-sm text-muted-foreground">{description}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

type Extents = Record<keyof CadMapCalibration, string>;

const EDGES: { key: keyof CadMapCalibration; label: string }[] = [
  { key: "worldMinX", label: "Left edge (X)" },
  { key: "worldMaxX", label: "Right edge (X)" },
  { key: "worldMinZ", label: "Top edge (Z)" },
  { key: "worldMaxZ", label: "Bottom edge (Z)" }
];

const NO_EXTENTS: Extents = { worldMinX: "", worldMaxX: "", worldMinZ: "", worldMaxZ: "" };

interface Draft {
  unitStatuses: OptionRow[];
  callPriorities: OptionRow[];
  incidentTypes: OptionRow[];
  map: { source: CadMapSource; imageUrl: string | null; extents: Extents };
  retentionDays: string;
}

function toDraft({ map, history, ...lists }: CadModuleSettings): Draft {
  // Edges the community typed itself. The built-in ones stay out of the form, so that saving
  // something else doesn't freeze them.
  const own = map.calibrationSource !== "platform" ? map.calibration : null;
  return {
    unitStatuses: toRows(lists.unitStatuses),
    callPriorities: toRows(lists.callPriorities),
    incidentTypes: toRows(lists.incidentTypes),
    map: {
      source: map.source,
      imageUrl: map.source === "custom" ? map.imageUrl : null,
      extents: own
        ? {
            worldMinX: String(own.worldMinX),
            worldMaxX: String(own.worldMaxX),
            worldMinZ: String(own.worldMinZ),
            worldMaxZ: String(own.worldMaxZ)
          }
        : NO_EXTENTS
    },
    retentionDays: history.retentionDays?.toString() ?? ""
  };
}

/** The switches, and three tabs of one draft that the save bar saves together. */
function Settings({ settings, catalog, erlcMap }: CadSettingsResponse) {
  const { toast } = useToast();
  const [tab, setTab] = useSearchParamState("tab", "features", { replace: true });
  const update = useUpdateCadSettings();
  const saved = toDraft(settings);
  const { draft, edit, discard, dirty } = useDraft(saved);
  useUnsavedChanges(dirty);

  const extents = parseExtents(draft.map.extents);
  const problem = findProblem(draft, extents);
  const builtInNames = settings.unitStatuses
    .filter(({ key }) => (builtInUnitStatuses as readonly string[]).includes(key))
    .map(({ label }) => label);

  function save() {
    if (extents === "invalid") return;
    const changed = (part: keyof Draft) => JSON.stringify(draft[part]) !== JSON.stringify(saved[part]);
    const days = draft.retentionDays.trim();
    const map: CadMapConfig = {
      source: draft.map.source,
      imageUrl: draft.map.imageUrl,
      calibration: extents
    };

    update.mutate(
      {
        ...(changed("unitStatuses") && { unitStatuses: toInput(draft.unitStatuses) }),
        ...(changed("callPriorities") && { callPriorities: toInput(draft.callPriorities) }),
        ...(changed("incidentTypes") && { incidentTypes: toInput(draft.incidentTypes) }),
        ...(changed("map") && { map }),
        ...(changed("retentionDays") && { history: { retentionDays: days ? Number(days) : null } })
      },
      {
        onSuccess: (next) => {
          // New entries come back with the key they were given.
          edit(toDraft(next));
          toast({ title: "CAD settings saved", variant: "success" });
        },
        onError: (error) =>
          toast({
            title: "Nothing was saved. Your changes are still here",
            description: errorMessage(error),
            variant: "destructive"
          })
      }
    );
  }

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty && !problem) save();
      }}
    >
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="gap-4 overflow-x-auto overflow-y-hidden whitespace-nowrap sm:gap-6">
          <TabsTrigger value="features">Features</TabsTrigger>
          <TabsTrigger value="lists">Statuses and priorities</TabsTrigger>
          <TabsTrigger value="map">Map</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="features">
          <Switches settings={settings} catalog={catalog} />
        </TabsContent>

        <TabsContent value="lists" className="flex flex-col gap-10">
          <Section
            title="Unit statuses"
            description={`The CAD needs ${new Intl.ListFormat("en-US").format(builtInNames)}. You can rename them, but not remove them.`}
          >
            <CadOptionsEditor
              noun="status"
              example="At hospital"
              builtIn={builtInUnitStatuses}
              rows={draft.unitStatuses}
              onChange={(unitStatuses) => edit({ unitStatuses })}
            />
          </Section>
          <Section
            title="Call priorities"
            description="The first is the most urgent, and its calls are at the top of the board."
          >
            <CadOptionsEditor
              noun="priority"
              example="Officer down"
              defaultLabel="New calls start as"
              rows={draft.callPriorities}
              onChange={(callPriorities) => edit({ callPriorities })}
            />
          </Section>
          {settings.modules.fire_ems ? (
            <Section title="Incident types" description="What Fire and EMS can write a report about.">
              <CadOptionsEditor
                noun="type"
                example="Hazmat"
                rows={draft.incidentTypes}
                onChange={(incidentTypes) => edit({ incidentTypes })}
              />
            </Section>
          ) : null}
        </TabsContent>

        <TabsContent value="map">
          <MapFields
            map={draft.map}
            onChange={(map) => edit({ map })}
            edges={extents === "invalid" ? null : extents}
            erlcMap={erlcMap}
          />
        </TabsContent>

        <TabsContent value="history">
          <Card className="p-5">
            <Field>
              <FieldLabel>Days to show</FieldLabel>
              <FieldControl>
                <Input
                  type="number"
                  inputMode="numeric"
                  value={draft.retentionDays}
                  onChange={(event) => edit({ retentionDays: event.target.value })}
                  placeholder="90"
                  className="w-32"
                />
              </FieldControl>
              <FieldDescription>
                How far back closed calls and old records go in the CAD. Leave it empty to show
                everything. Nothing gets deleted.
              </FieldDescription>
            </Field>
          </Card>
        </TabsContent>
      </Tabs>

      <SaveBar dirty={dirty} saving={update.isPending} onDiscard={discard} problem={problem} />
    </form>
  );
}

function MapFields({
  map,
  onChange,
  edges,
  erlcMap
}: {
  map: Draft["map"];
  onChange: (map: Draft["map"]) => void;
  /** The edges typed in, once they make sense. */
  edges: CadMapCalibration | null;
  erlcMap: CadSettingsResponse["erlcMap"];
}) {
  const own = map.source === "custom";
  const imageUrl = own ? map.imageUrl : erlcMap.imageUrl;
  const calibration = edges ?? erlcMap.calibration;

  return (
    <Card className="flex flex-col gap-5 p-5">
      <SegmentedControl
        aria-label="Map"
        className="self-start bg-background"
        value={map.source}
        onValueChange={(source) => {
          if (source === "custom") onChange({ ...map, source, extents: NO_EXTENTS });
          if (source === "erlc_default") onChange({ source, imageUrl: null, extents: NO_EXTENTS });
        }}
      >
        <SegmentedControlItem value="erlc_default">ER:LC map</SegmentedControlItem>
        <SegmentedControlItem value="custom">Your own picture</SegmentedControlItem>
      </SegmentedControl>

      {own ? (
        <Field>
          <FieldLabel>Picture</FieldLabel>
          <CommunityImagePicker
            api={api}
            scope="cad_map"
            value={map.imageUrl}
            onChange={(next) => onChange({ ...map, imageUrl: next })}
            previewClassName="h-24 w-36 sm:h-40 sm:w-64"
          />
        </Field>
      ) : null}

      {imageUrl && calibration ? <MapCheck imageUrl={imageUrl} calibration={calibration} /> : null}

      <fieldset>
        <legend className="text-sm font-medium">Where the map's edges are in the game</legend>
        <p className="text-sm text-muted-foreground">
          {own
            ? "Leave all four empty if your picture covers the same area as the ER:LC map."
            : "Leave all four empty unless the dots are off."}{" "}
          The dots above move while you type.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {EDGES.map(({ key, label }) => (
            <Field key={key}>
              <FieldLabel>{label}</FieldLabel>
              <FieldControl>
                <Input
                  type="number"
                  step="any"
                  inputMode="decimal"
                  value={map.extents[key]}
                  onChange={(event) =>
                    onChange({ ...map, extents: { ...map.extents, [key]: event.target.value } })
                  }
                  placeholder={erlcMap.calibration ? String(erlcMap.calibration[key]) : undefined}
                />
              </FieldControl>
            </Field>
          ))}
        </div>
      </fieldset>
    </Card>
  );
}

const NO_PLAYERS = {
  loading: "Loading players…",
  connected:
    "Nobody is in your game right now. Join it to check that your dot is on the right postal.",
  none: "Connect your game server to check that players show up on the right postal.",
  unreachable: "Couldn't load the players in your game. Trying again."
};

/** Players in the game on the map, to see whether it puts them where the game says they are. */
function MapCheck({ imageUrl, calibration }: { imageUrl: string; calibration: CadMapCalibration }) {
  const { data, isError } = useMapPlayers();
  const players = data?.players ?? [];
  const game = isError ? "unreachable" : (data?.game ?? "loading");

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground" role="status">
        {players.length > 0
          ? "These are the players in your game right now, each with the postal the game gives for them. It should be the postal drawn there on the map."
          : NO_PLAYERS[game]}
      </p>
      <GameMap
        imageUrl={imageUrl}
        calibration={calibration}
        className="h-80 rounded bg-background sm:h-[32rem]"
      >
        {(at) =>
          players.map((player) => (
            <span
              key={player.robloxId}
              role="img"
              aria-label={`${player.name}, ${player.postal ? `postal ${player.postal}` : "no postal"}`}
              title={player.name}
              className="absolute size-3 rounded-full bg-foreground ring-2 ring-background"
              style={at(player.x, player.z)}
            >
              <span className="text-callsign absolute left-full top-1/2 ml-1.5 -translate-y-1/2 whitespace-nowrap rounded bg-background px-1.5 text-[13px] leading-5">
                {player.postal ?? player.name}
              </span>
            </span>
          ))
        }
      </GameMap>
    </div>
  );
}

/** Why the draft can't be saved as it is. */
function findProblem(draft: Draft, extents: ReturnType<typeof parseExtents>): string | null {
  const lists = [
    ["unit status", draft.unitStatuses],
    ["call priority", draft.callPriorities],
    ["incident type", draft.incidentTypes]
  ] as const;
  const unnamed = lists.find(([, rows]) => rows.some((row) => !row.label.trim()));
  if (unnamed) return `Name every ${unnamed[0]}`;
  for (const [, rows] of lists) {
    const names = rows.map((row) => row.label.trim().toLowerCase());
    const twice = rows.find((_, index) => names.indexOf(names[index]) !== index);
    if (twice) return `"${twice.label.trim()}" is in the list twice`;
  }
  if (extents === "invalid") {
    return "Fill in all four edges of the map. Left and right can't be the same, and neither can top and bottom.";
  }
  const days = draft.retentionDays.trim();
  if (days && !(Number.isInteger(Number(days)) && Number(days) >= 1 && Number(days) <= 3650)) {
    return "Days to show has to be a whole number from 1 to 3650";
  }
  return null;
}

/** The four edges, or null when none are filled in (zeros count as empty). */
function parseExtents(extents: Extents): CadMapCalibration | null | "invalid" {
  const values = Object.values(extents).map((value) => value.trim());
  if (values.every((value) => value === "" || Number(value) === 0)) return null;
  if (values.some((value) => value === "" || !Number.isFinite(Number(value)))) return "invalid";

  const edges: CadMapCalibration = {
    worldMinX: Number(extents.worldMinX),
    worldMaxX: Number(extents.worldMaxX),
    worldMinZ: Number(extents.worldMinZ),
    worldMaxZ: Number(extents.worldMaxZ)
  };
  const flat = edges.worldMinX === edges.worldMaxX || edges.worldMinZ === edges.worldMaxZ;
  return flat ? "invalid" : edges;
}
