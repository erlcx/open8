import { useState, type FormEvent } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CommunityImagePicker,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  IMAGE_ASPECTS,
  Input,
  PageHeader,
  SaveBar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Textarea,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { api, type CommunityRecord } from "../../lib/api";
import { weekdays } from "../../lib/days";
import { useUpdateCommunity } from "../../lib/communities";
import { useConfirm } from "../../lib/use-confirm";
import { useDraft } from "../../lib/use-draft";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "./community-layout";
import {
  AccentColorField,
  AppSwitch,
  type CommunityFieldErrors,
  type CommunityFieldValues,
  hasErrors,
  timezoneLabel,
  timezoneOptions,
  validateCommunityFields
} from "./community-form";

const valuesOf = (community: CommunityRecord): CommunityFieldValues => ({
  name: community.name,
  shortName: community.shortName ?? "",
  description: community.description ?? "",
  logoUrl: community.logoUrl ?? "",
  bannerUrl: community.bannerUrl ?? "",
  accentColor: community.accentColor ?? "",
  timezone: community.timezone,
  erlcServerCode: community.erlcServerCode ?? "",
  discordInviteUrl: community.discordInviteUrl ?? "",
  website: community.settings.socials?.website ?? "",
  youtube: community.settings.socials?.youtube ?? "",
  twitter: community.settings.socials?.twitter ?? "",
  warningPointLimit: community.warningPointLimit?.toString() ?? "",
  weekStartsOn: String(community.weekStartsOn)
});

const links: { key: keyof CommunityFieldValues; label: string; placeholder: string; isUrl?: boolean }[] = [
  { key: "discordInviteUrl", label: "Discord invite", placeholder: "https://discord.gg/libertycounty" },
  { key: "erlcServerCode", label: "ER:LC server code", placeholder: "LCRP1", isUrl: false },
  { key: "website", label: "Website", placeholder: "https://libertycountyrp.com" },
  { key: "youtube", label: "YouTube", placeholder: "https://youtube.com/@libertycountyrp" },
  { key: "twitter", label: "X (Twitter)", placeholder: "https://x.com/libertycountyrp" }
];

export function CommunitySettingsPage() {
  const { community, viewer } = useCommunityContext();
  const update = useUpdateCommunity();
  const { toast } = useToast();
  const { draft: values, edit, discard, dirty } = useDraft(valuesOf(community));
  useUnsavedChanges(dirty);
  const [errors, setErrors] = useState<CommunityFieldErrors>({});

  if (!viewer.canUpdate) {
    return <Forbidden description="You don't have permission to change the community's settings." />;
  }

  function setField(key: keyof CommunityFieldValues, value: string) {
    edit({ [key]: value });
    setErrors(({ [key]: _, ...rest }) => rest);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, value.trim()])
    ) as unknown as CommunityFieldValues;
    const problems = validateCommunityFields(next);
    setErrors(problems);
    if (hasErrors(problems)) {
      const form = event.currentTarget;
      requestAnimationFrame(() =>
        form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      );
      return;
    }

    edit(next);
    const { website, youtube, twitter, ...fields } = next;
    const socials = Object.fromEntries(
      Object.entries({ website, youtube, twitter }).filter(([, url]) => url)
    );
    update.mutate(
      {
        ...fields,
        shortName: next.shortName || null,
        description: next.description || null,
        accentColor: next.accentColor || null,
        erlcServerCode: next.erlcServerCode || null,
        settings: { ...community.settings, socials },
        warningPointLimit: next.warningPointLimit ? Number(next.warningPointLimit) : null,
        weekStartsOn: Number(next.weekStartsOn)
      },
      {
        onSuccess: () => toast({ title: "Changes saved", variant: "success" }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  const zones = timezoneOptions.includes(values.timezone)
    ? timezoneOptions
    : [values.timezone, ...timezoneOptions];

  return (
    <Stack gap="lg" className="max-w-2xl">
      <PageHeader title="Community" />

      <form onSubmit={handleSubmit} noValidate>
        <Stack gap="lg">
          <Card>
            <CardContent className="pt-5">
              <Stack gap="md">
                <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
                  <Field required error={errors.name}>
                    <FieldLabel>Name</FieldLabel>
                    <FieldControl>
                      <Input
                        value={values.name}
                        onChange={(event) => setField("name", event.target.value)}
                        placeholder="Liberty County Roleplay"
                        maxLength={120}
                        required
                      />
                    </FieldControl>
                  </Field>
                  <Field error={errors.shortName}>
                    <FieldLabel>Short name</FieldLabel>
                    <FieldControl>
                      <Input
                        value={values.shortName}
                        onChange={(event) => setField("shortName", event.target.value)}
                        placeholder="LCRP"
                        maxLength={24}
                      />
                    </FieldControl>
                  </Field>
                </div>
                <Field error={errors.description}>
                  <FieldLabel>Description</FieldLabel>
                  <FieldControl>
                    <Textarea
                      value={values.description}
                      onChange={(event) => setField("description", event.target.value)}
                      placeholder="Serious roleplay across Liberty County with police, fire, EMS and civilians."
                      maxLength={1000}
                      rows={3}
                    />
                  </FieldControl>
                  <FieldDescription>People see this before they join.</FieldDescription>
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel>Time zone</FieldLabel>
                    <Select value={values.timezone} onValueChange={(zone) => setField("timezone", zone)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {zones.map((zone) => (
                          <SelectItem key={zone} value={zone}>
                            {timezoneLabel(zone)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <FieldLabel>First day of the week</FieldLabel>
                    <Select value={values.weekStartsOn} onValueChange={(day) => setField("weekStartsOn", day)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                          <SelectItem key={day} value={String(day)}>
                            {weekdays[day]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FieldDescription>Duty hours are counted from this day.</FieldDescription>
                  </Field>
                </div>
              </Stack>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Look</CardTitle>
            </CardHeader>
            <CardContent>
              <Stack gap="md">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field error={errors.logoUrl}>
                    <FieldLabel>Logo</FieldLabel>
                    <CommunityImagePicker
                      api={api}
                      scope="community_brand"
                      value={values.logoUrl || null}
                      onChange={(url) => setField("logoUrl", url ?? "")}
                    />
                  </Field>
                  <Field error={errors.bannerUrl}>
                    <FieldLabel>Banner</FieldLabel>
                    <CommunityImagePicker
                      api={api}
                      scope="community_brand"
                      value={values.bannerUrl || null}
                      onChange={(url) => setField("bannerUrl", url ?? "")}
                      aspect={IMAGE_ASPECTS.banner}
                      previewClassName="h-16 w-28"
                    />
                  </Field>
                </div>
                <AccentColorField
                  value={values.accentColor}
                  onChange={(value) => setField("accentColor", value)}
                  error={errors.accentColor}
                />
              </Stack>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Links</CardTitle>
              <CardDescription>Members see these on Home.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {links.map(({ key, label, placeholder, isUrl = true }) => (
                <Field key={key} error={errors[key]}>
                  <FieldLabel>{label}</FieldLabel>
                  <FieldControl>
                    <Input
                      value={values[key]}
                      onChange={(event) => setField(key, event.target.value)}
                      placeholder={placeholder}
                      inputMode={isUrl ? "url" : undefined}
                    />
                  </FieldControl>
                </Field>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Warnings</CardTitle>
            </CardHeader>
            <CardContent>
              <Field error={errors.warningPointLimit}>
                <FieldLabel>Point limit</FieldLabel>
                <FieldControl>
                  <Input
                    value={values.warningPointLimit}
                    onChange={(event) => setField("warningPointLimit", event.target.value)}
                    placeholder="10"
                    inputMode="numeric"
                    maxLength={4}
                    className="w-28"
                  />
                </FieldControl>
                <FieldDescription>
                  Staff see when someone's warnings add up to this. Nothing happens to them automatically. Leave it
                  empty for no limit.
                </FieldDescription>
              </Field>
            </CardContent>
          </Card>

          <Apps />

          <SaveBar
            dirty={dirty}
            saving={update.isPending}
            problem={hasErrors(errors) ? "Fix the fields marked in red" : null}
            onDiscard={() => {
              discard();
              setErrors({});
            }}
          />
        </Stack>
      </form>
    </Stack>
  );
}

const apps = [
  {
    key: "cadEnabled",
    name: "CAD",
    description: "Dispatch, units and calls.",
    off: "It closes for everyone, including you. Nothing is deleted, and you can turn it back on."
  },
  {
    key: "radioEnabled",
    name: "Radio",
    description: "Voice channels.",
    off: "Everyone in a voice channel is disconnected. Nothing is deleted, and you can turn it back on."
  }
] as const;

/** The CAD and the Radio, on or off. */
function Apps() {
  const { community } = useCommunityContext();
  const update = useUpdateCommunity();
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();

  async function set({ key, name }: (typeof apps)[number], on: boolean) {
    await update.mutateAsync({ [key]: on });
    toast({ title: `${name} turned ${on ? "on" : "off"}`, variant: "success" });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Apps</CardTitle>
        <CardDescription>These switches save right away.</CardDescription>
      </CardHeader>
      <CardContent>
        <Stack gap="md">
          {apps.map((app) => (
            <AppSwitch
              key={app.key}
              label={app.name}
              description={app.description}
              checked={community[app.key]}
              disabled={update.isPending}
              onChange={(on) => {
                if (on) {
                  set(app, true).catch((error) =>
                    toast({ title: errorMessage(error), variant: "destructive" })
                  );
                  return;
                }
                confirm({
                  title: `Turn off the ${app.name}?`,
                  description: app.off,
                  confirmLabel: `Turn off the ${app.name}`,
                  destructive: true,
                  onConfirm: () => set(app, false)
                });
              }}
            />
          ))}
        </Stack>
      </CardContent>
      {dialog}
    </Card>
  );
}
