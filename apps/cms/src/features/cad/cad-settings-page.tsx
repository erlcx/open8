import type { ReactNode } from "react";
import {
  Button,
  Card,
  CommunityImagePicker,
  ErrorState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
  SaveBar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Switch,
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
import { useCadSettings, useUpdateCadSettings } from "../../lib/cad";
import { useDraft } from "../../lib/use-draft";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { CadOptionsEditor, toInput, toRows, type OptionRow } from "./cad-options-editor";

export function CadSettingsPage() {
  const { viewer } = useCommunityContext();
  const query = useCadSettings({ enabled: viewer.canManageCadSettings });

  return (
    <Stack gap="lg" className="max-w-3xl">
      <PageHeader title="CAD modules" />
      {!viewer.canManageCadSettings ? (
        <Forbidden description="You don't have permission to configure the CAD." />
      ) : query.isPending ? (
        <LoadingState label="Loading CAD settings…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <>
          <Switches {...query.data} />
          <SavedSettings settings={query.data.settings} />
        </>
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

/** What the CAD has in it. Each switch saves at once. */
function Switches({ settings, catalog }: CadSettingsResponse) {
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
      <SwitchRow
        label="Patient care notes"
        description="Lets Fire/EMS write medical notes on an incident report."
        checked={settings.fireEms.patientCareNotes}
        onChange={(on) => change("Patient care notes", on, { fireEms: { patientCareNotes: on } })}
      />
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

/** Everything that waits for the save bar. */
function SavedSettings({ settings }: { settings: CadModuleSettings }) {
  const { toast } = useToast();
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
        // The server saves one part after the other, so it can stop halfway. The settings are
        // loaded again after a failure, and whatever didn't make it still counts as unsaved.
        onError: (error) =>
          toast({
            title: "Couldn't save everything",
            description: `${errorMessage(error)} What wasn't saved is still on this page.`,
            variant: "destructive"
          })
      }
    );
  }

  return (
    <form
      className="flex flex-col gap-10 pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (dirty && !problem) save();
      }}
    >
      <Section
        title="Unit statuses"
        description={`The CAD needs ${new Intl.ListFormat("en-GB").format(builtInNames)}. You can rename them, but not remove them.`}
      >
        <CadOptionsEditor
          noun="status"
          example="At hospital"
          builtIn={builtInUnitStatuses}
          rows={draft.unitStatuses}
          onChange={(unitStatuses) => edit({ unitStatuses })}
        />
      </Section>
      <Section title="Call priorities" description="The first is P1. Its calls are at the top of the board.">
        <CadOptionsEditor
          noun="priority"
          example="Officer down"
          defaultLabel="New calls start as"
          rows={draft.callPriorities}
          onChange={(callPriorities) => edit({ callPriorities })}
        />
      </Section>
      <Section title="Incident types" description="What Fire/EMS can file a report about.">
        <CadOptionsEditor
          noun="type"
          example="Hazmat"
          rows={draft.incidentTypes}
          onChange={(incidentTypes) => edit({ incidentTypes })}
        />
      </Section>
      <Section title="Live map">
        <MapFields
          map={draft.map}
          onChange={(map) => edit({ map })}
          builtIn={settings.map.calibrationSource === "platform" ? settings.map.calibration : null}
        />
      </Section>
      <Section title="History">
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
              How far back closed calls and old records go in the CAD. Leave it empty to show everything.
              Nothing gets deleted.
            </FieldDescription>
          </Field>
        </Card>
      </Section>

      <SaveBar dirty={dirty} saving={update.isPending} onDiscard={discard} problem={problem} />
    </form>
  );
}

function MapFields({
  map,
  onChange,
  builtIn
}: {
  map: Draft["map"];
  onChange: (map: Draft["map"]) => void;
  /** The edges of the built-in map, when that's what's in use. */
  builtIn: CadMapCalibration | null;
}) {
  const ownEdges = Object.values(map.extents).some(Boolean);

  return (
    <Card className="flex flex-col gap-4 p-5">
      <Field>
        <FieldLabel>Map</FieldLabel>
        <Select
          value={map.source}
          onValueChange={(source) =>
            onChange(
              source === "custom"
                ? { ...map, source }
                : { source: "erlc_default", imageUrl: null, extents: NO_EXTENTS }
            )
          }
        >
          <SelectTrigger className="max-w-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="erlc_default">Built-in ER:LC map</SelectItem>
            <SelectItem value="custom">Your own picture</SelectItem>
          </SelectContent>
        </Select>
      </Field>

      {map.source === "custom" ? (
        <>
          <Field>
            <FieldLabel>Picture</FieldLabel>
            <CommunityImagePicker
              api={api}
              scope="cad_map"
              value={map.imageUrl}
              onChange={(imageUrl) => onChange({ ...map, imageUrl })}
              previewClassName="h-24 w-36 sm:h-40 sm:w-64"
            />
          </Field>
          <fieldset>
            <legend className="text-sm font-medium">Where the picture's edges are in the game</legend>
            <p className="text-sm text-muted-foreground">
              Point at someone on the live map to read their coordinates. Leave all four empty if your
              picture covers the same area as the built-in map.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {EDGES.map(({ key, label }) => (
                <Field key={key}>
                  <FieldLabel>{label}</FieldLabel>
                  <FieldControl>
                    <Input
                      type="number"
                      inputMode="decimal"
                      value={map.extents[key]}
                      onChange={(event) =>
                        onChange({ ...map, extents: { ...map.extents, [key]: event.target.value } })
                      }
                      placeholder={String(builtIn?.[key] ?? (key.includes("Max") ? 3121 : 0))}
                    />
                  </FieldControl>
                </Field>
              ))}
            </div>
          </fieldset>
        </>
      ) : ownEdges ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          The edges of this map were changed for your community.
          <Button variant="outline" size="sm" type="button" onClick={() => onChange({ ...map, extents: NO_EXTENTS })}>
            Use the built-in edges
          </Button>
        </div>
      ) : null}
    </Card>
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
