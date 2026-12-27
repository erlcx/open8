import { useEffect, useState } from "react";
import { ClipboardList, Clock, Flame, Map as MapIcon, MonitorCog, Radio, Siren } from "lucide-react";
import {
  Button,
  Card,
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Switch,
  useToast
} from "@openten8/ui";
import {
  builtInUnitStatuses,
  type CadLists,
  type CadMapCalibration,
  type CadMapConfig,
  type CadMapSource,
  type CadModule
} from "@openten8/types";

import { api, type CadOptionInput } from "../../lib/api";
import { CommunityImagePicker } from "@openten8/ui";
import { errorMessage } from "@openten8/api-client";
import { useCadSettings, useUpdateCadSettings } from "../../lib/cad";
import { useCommunityContext } from "../communities/community-layout";
import { CadOptionsSection } from "./cad-options-section";

export function CadSettingsPage() {
  const { community, viewer } = useCommunityContext();
  const { toast } = useToast();

  const query = useCadSettings({ enabled: viewer.canManageCadSettings });
  const update = useUpdateCadSettings();

  if (!viewer.canManageCadSettings) {
    return (
      <Stack gap="lg">
        <PageHeader eyebrow={community.name} title="CAD modules" />
        <Forbidden description="You don't have permission to configure the CAD." />
      </Stack>
    );
  }

  function toggle(key: CadModule, enabled: boolean) {
    update.mutate(
      { modules: { [key]: enabled } },
      {
        onSuccess: () => toast({ title: "CAD modules saved", variant: "success" }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="CAD modules"
        description="Choose which CAD tools your community runs. Enabling a module will allow your community to use it, while disabling it will hide it from the CAD."
      />

      {query.isPending ? (
        <LoadingState label="Loading CAD modules…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <>
          <Card className="divide-y divide-border p-0">
            {query.data.catalog.map((module) => {
              const enabled = query.data.settings.modules[module.key];
              const inputId = `cad-module-${module.key}`;
              return (
                <div key={module.key} className="flex items-center justify-between gap-4 px-4 py-3.5">
                  <label htmlFor={inputId} className="min-w-0 cursor-pointer">
                    <div className="flex items-center gap-2 font-medium">
                      <MonitorCog aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                      {module.label}
                    </div>
                    <p className="mt-0.5 text-sm text-muted-foreground">{module.description}</p>
                  </label>
                  <Switch
                    id={inputId}
                    checked={enabled}
                    onCheckedChange={(checked) => toggle(module.key, checked)}
                    aria-label={`${module.label} enabled`}
                  />
                </div>
              );
            })}
          </Card>

          <ListSections lists={query.data.settings} />

          <LiveMapSection
            source={query.data.settings.map.source}
            imageUrl={query.data.settings.map.imageUrl}
            calibration={query.data.settings.map.calibration}
            calibrationSource={query.data.settings.map.calibrationSource ?? "community"}
          />

          <FireEmsSection
            patientCareNotes={query.data.settings.fireEms.patientCareNotes}
          />

          <HistoryRetentionSection
            retentionDays={query.data.settings.history.retentionDays}
          />
        </>
      )}
    </Stack>
  );
}

/** The lists the CAD offers: unit statuses, call priorities and incident types. */
function ListSections({ lists }: { lists: CadLists }) {
  const { toast } = useToast();
  const update = useUpdateCadSettings();
  const builtInNames = lists.unitStatuses
    .filter(({ key }) => (builtInUnitStatuses as readonly string[]).includes(key))
    .map(({ label }) => label);

  const list = (name: keyof CadLists, title: string) => ({
    title,
    options: lists[name],
    saving: update.isPending && update.variables[name] !== undefined,
    onSave: (options: CadOptionInput[]) =>
      update.mutate(
        { [name]: options },
        {
          onSuccess: () => toast({ title: `${title} saved`, variant: "success" }),
          onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
        }
      )
  });

  return (
    <>
      <CadOptionsSection
        {...list("unitStatuses", "Unit statuses")}
        icon={<Radio aria-hidden />}
        description={`The CAD uses ${new Intl.ListFormat("en").format(builtInNames)} itself, so they can't be removed.`}
        noun="status"
        example="At hospital"
        builtIn={builtInUnitStatuses}
      />
      <CadOptionsSection
        {...list("callPriorities", "Call priorities")}
        icon={<Siren aria-hidden />}
        description="The top one is P1, and its calls come first on the board."
        noun="priority"
        example="Officer down"
        defaultLabel="New calls start as"
      />
      <CadOptionsSection
        {...list("incidentTypes", "Incident types")}
        icon={<ClipboardList aria-hidden />}
        description="What Fire/EMS can file an incident report as."
        noun="type"
        example="Hazmat"
      />
    </>
  );
}

/**
 * Fire/EMS options. Patient care notes carry sensitive medical detail, so they're
 * opt-in; when off, the patient-note surface/endpoints are unavailable.
 */
function FireEmsSection({
  patientCareNotes
}: {
  patientCareNotes: boolean;
}) {
  const { toast } = useToast();
  const update = useUpdateCadSettings();

  return (
    <Card className="p-5">
      <Stack gap="md">
        <div className="flex items-center gap-2">
          <Flame aria-hidden className="size-4 text-muted-foreground" />
          <h2 className="font-medium">Fire / EMS</h2>
        </div>
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="fire-ems-pcn" className="min-w-0 cursor-pointer">
            <div className="font-medium">Patient care notes</div>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Let Fire/EMS staff attach patient care notes to incident reports. These hold sensitive
              detail, so they're off until you turn them on.
            </p>
          </label>
          <Switch
            id="fire-ems-pcn"
            checked={patientCareNotes}
            onCheckedChange={(checked) =>
              update.mutate(
                { fireEms: { patientCareNotes: checked } },
                {
                  onSuccess: () => toast({ title: "Patient care notes saved", variant: "success" }),
                  onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
                }
              )
            }
            aria-label="Patient care notes enabled"
          />
        </div>
      </Stack>
    </Card>
  );
}

/**
 * CAD history retention. History is never destructively deleted — this is a
 * read-window.
 */
function HistoryRetentionSection({
  retentionDays
}: {
  retentionDays: number | null;
}) {
  const { toast } = useToast();
  const update = useUpdateCadSettings();
  const [value, setValue] = useState(retentionDays != null ? String(retentionDays) : "");

  useEffect(() => {
    setValue(retentionDays != null ? String(retentionDays) : "");
  }, [retentionDays]);

  function save() {
    const trimmed = value.trim();
    let days: number | null;
    if (trimmed === "") {
      days = null;
    } else {
      const parsed = Number(trimmed);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
        toast({
          title: "Check the retention window",
          description: "Enter a whole number of days (1–3650), or leave it blank for no limit.",
          variant: "destructive"
        });
        return;
      }
      days = parsed;
    }
    update.mutate(
      { history: { retentionDays: days } },
      {
        onSuccess: () => toast({ title: "History retention saved", variant: "success" }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  return (
    <Card className="p-5">
      <Stack gap="md">
        <div className="flex items-center gap-2">
          <Clock aria-hidden className="size-4 text-muted-foreground" />
          <h2 className="font-medium">CAD history retention</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          How far back the CAD history surface shows closed calls, past records, and removed notes.
          This is a display window — nothing is deleted. Leave it blank for no limit.
        </p>
        <Field>
          <FieldLabel>Retention window (days)</FieldLabel>
          <FieldControl>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={3650}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder="No limit"
              className="max-w-[12rem]"
            />
          </FieldControl>
        </Field>
        <div>
          <Button onClick={save} loading={update.isPending}>
            Save retention
          </Button>
        </div>
      </Stack>
    </Card>
  );
}

const CALIBRATION_FIELDS: { key: keyof CadMapCalibration; label: string }[] = [
  { key: "worldMinX", label: "World min X (left edge)" },
  { key: "worldMaxX", label: "World max X (right edge)" },
  { key: "worldMinZ", label: "World min Z (top edge)" },
  { key: "worldMaxZ", label: "World max Z (bottom edge)" }
];

/**
 * The Dispatch live-map config: a base map image + a world→pixel calibration. The
 * platform-maintained ER:LC default is resolved by the API; custom-game communities
 * can upload their own. The CAD plots in-game positions onto this image — see the
 * dispatch live map.
 */
function LiveMapSection({
  source,
  imageUrl,
  calibration,
  calibrationSource
}: {
  source: CadMapSource;
  imageUrl: string | null;
  calibration: CadMapCalibration | null;
  calibrationSource: "community" | "platform";
}) {
  const { toast } = useToast();
  const update = useUpdateCadSettings();

  const [mapSource, setMapSource] = useState<CadMapSource>(source);
  const [image, setImage] = useState<string | null>(imageUrl);
  // An override is what the community typed; a platform-resolved calibration
  // leaves the fields empty (the real values show as placeholders) so that saving
  // this page for an unrelated reason doesn't freeze today's default into an
  // override that never picks up a correction.
  const overridden = calibrationSource === "community" && calibration !== null;
  const [extents, setExtents] = useState<Record<keyof CadMapCalibration, string>>(
    toFormState(overridden ? calibration : null)
  );

  // Re-seed when the persisted config changes (e.g. after a save elsewhere).
  useEffect(() => {
    setMapSource(source);
    setImage(imageUrl);
    setExtents(toFormState(overridden ? calibration : null));
  }, [source, imageUrl, calibration, overridden]);

  function save() {
    const parsed = parseExtents(extents);
    if (parsed === "invalid") {
      toast({
        title: "Check the calibration values",
        description: "All four extents must be numbers, and the X and Z ranges can't be zero.",
        variant: "destructive"
      });
      return;
    }
    const map: CadMapConfig =
      mapSource === "custom"
        ? { source: "custom", imageUrl: image, calibration: parsed }
        : { source: "erlc_default", imageUrl: null, calibration: parsed };
    update.mutate(
      { map },
      {
        onSuccess: () => toast({ title: "Live map saved", variant: "success" }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  return (
    <Card className="p-5">
      <Stack gap="md">
        <div className="flex items-center gap-2">
          <MapIcon aria-hidden className="size-4 text-muted-foreground" />
          <h2 className="font-medium">Dispatch live map</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          Choose the maintained ER:LC map or upload a custom base map for live in-game positions.
        </p>

        <Field>
          <FieldLabel>Map source</FieldLabel>
          <FieldControl>
            <Select value={mapSource} onValueChange={(value) => setMapSource(value as CadMapSource)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="erlc_default">ER:LC maintained map</SelectItem>
                <SelectItem value="custom">Custom map</SelectItem>
              </SelectContent>
            </Select>
          </FieldControl>
        </Field>

        {mapSource === "custom" ? (
          <Field>
            <FieldLabel>Base map image</FieldLabel>
            <CommunityImagePicker
              api={api}
              scope="cad_map"
              value={image}
              onChange={(url) => setImage(url ?? null)}
              previewClassName="h-40 w-full"
            />
          </Field>
        ) : (
          <p className="rounded-md border border-dashed border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
            The CAD will use the platform-maintained ER:LC map.
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {CALIBRATION_FIELDS.map((field) => (
            <Field key={field.key}>
              <FieldLabel>{field.label}</FieldLabel>
              <FieldControl>
                <Input
                  type="number"
                  inputMode="decimal"
                  value={extents[field.key]}
                  onChange={(event) =>
                    setExtents((prev) => ({ ...prev, [field.key]: event.target.value }))
                  }
                  placeholder={calibration ? String(calibration[field.key]) : "0"}
                />
              </FieldControl>
            </Field>
          ))}
        </div>
        {overridden && mapSource === "erlc_default" ? (
          <p className="text-xs text-muted-foreground">
            This community overrides the maintained ER:LC calibration.{" "}
            <button
              type="button"
              className="font-medium text-foreground underline underline-offset-2"
              onClick={() => setExtents(toFormState(null))}
            >
              Clear the override
            </button>{" "}
            and save to follow the platform default again.
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Calibration maps a game coordinate to the image edges: the X range is the coordinate at
          the left vs. right edge, the Z range is the coordinate at the top vs. bottom edge. ER:LC
          reports a player's position as pixels on its own 3121×3121 map image, measured from the
          top-left corner (+X right, +Z down), so the maintained map uses 0–3121 on both axes; a
          custom base map needs the coordinates its own edges sit at. Hover a marker on the live map
          to read a player's real coordinates. Leave all four at 0 for the platform defaults.
        </p>

        <div>
          <Button onClick={save} loading={update.isPending}>
            Save live map
          </Button>
        </div>
      </Stack>
    </Card>
  );
}

function toFormState(calibration: CadMapCalibration | null): Record<keyof CadMapCalibration, string> {
  return {
    worldMinX: calibration ? String(calibration.worldMinX) : "",
    worldMaxX: calibration ? String(calibration.worldMaxX) : "",
    worldMinZ: calibration ? String(calibration.worldMinZ) : "",
    worldMaxZ: calibration ? String(calibration.worldMaxZ) : ""
  };
}

/** Parse the calibration form: all-empty/all-zero ⇒ null (cleared); valid ⇒ object; else "invalid". */
function parseExtents(
  extents: Record<keyof CadMapCalibration, string>
): CadMapCalibration | null | "invalid" {
  const entries = Object.values(extents).map((value) => value.trim());
  if (entries.every((value) => value === "" || value === "0")) return null;

  const numbers = {} as CadMapCalibration;
  for (const { key } of CALIBRATION_FIELDS) {
    const n = Number(extents[key]);
    if (extents[key].trim() === "" || !Number.isFinite(n)) return "invalid";
    numbers[key] = n;
  }
  if (numbers.worldMinX === numbers.worldMaxX || numbers.worldMinZ === numbers.worldMaxZ) {
    return "invalid";
  }
  return numbers;
}
