import { useState } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  IMAGE_ASPECTS,
  Input,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Textarea,
  useToast
} from "@open8/ui";

import { useUpdateCommunity } from "../../lib/communities";
import { errorMessage } from "@open8/api-client";
import { api, type CommunitySettings, type UpdateCommunityInput } from "../../lib/api";
import { useDraft } from "../../lib/use-draft";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { CommunityImagePicker } from "@open8/ui";
import { useCommunityContext } from "./community-layout";
import { AccentColorField, AppSwitch, accessModeDescription, accessModeOptions, type CommunityFieldErrors, type CommunityFieldValues, hasErrors, timezoneOptions, validateCommunityFields } from "./community-form";
import { communityAccessModeLabels as accessModeLabel } from "@open8/types";

function valuesFromCommunity(community: ReturnType<typeof useCommunityContext>["community"]): CommunityFieldValues {
  const settings = community.settings ?? {};
  return {
    name: community.name,
    shortName: community.shortName ?? "",
    description: community.description ?? "",
    logoUrl: community.logoUrl ?? "",
    bannerUrl: community.bannerUrl ?? "",
    accentColor: community.accentColor ?? "",
    region: community.region ?? "",
    timezone: community.timezone,
    discordInviteUrl: community.discordInviteUrl ?? "",
    erlcServerCode: community.erlcServerCode ?? "",
    accessMode: community.accessMode,
    cadEnabled: community.cadEnabled,
    radioEnabled: community.radioEnabled,
    website: settings.socials?.website ?? "",
    twitter: settings.socials?.twitter ?? "",
    youtube: settings.socials?.youtube ?? ""
  };
}

function mergeSettings(existing: CommunitySettings, values: CommunityFieldValues): CommunitySettings {
  const next: CommunitySettings = { ...existing };

  const socials = { ...existing.socials };
  for (const key of ["website", "twitter", "youtube"] as const) {
    const value = values[key].trim();
    if (value) socials[key] = value;
    else delete socials[key];
  }
  if (Object.keys(socials).length > 0) next.socials = socials;
  else delete next.socials;

  return next;
}

export function CommunitySettingsPage() {
  const { community, viewer } = useCommunityContext();
  const update = useUpdateCommunity();
  const { toast } = useToast();
  const canUpdate = viewer.canUpdate;

  const saved = valuesFromCommunity(community);
  const { draft: values, edit, dirty } = useDraft(saved);
  useUnsavedChanges(dirty);
  const [errors, setErrors] = useState<CommunityFieldErrors>({});

  function setField<K extends keyof CommunityFieldValues>(key: K, value: CommunityFieldValues[K]) {
    edit({ [key]: value });
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!canUpdate) return;

    const validation = validateCommunityFields(values);
    setErrors(validation);
    if (hasErrors(validation)) return;

    const next = Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value])
    ) as unknown as CommunityFieldValues;
    edit(next);

    const input: UpdateCommunityInput = {
      name: next.name,
      shortName: next.shortName || null,
      description: next.description || null,
      logoUrl: next.logoUrl,
      bannerUrl: next.bannerUrl,
      accentColor: next.accentColor || null,
      region: next.region || null,
      timezone: next.timezone,
      discordInviteUrl: next.discordInviteUrl,
      erlcServerCode: next.erlcServerCode || null,
      accessMode: next.accessMode,
      cadEnabled: next.cadEnabled,
      radioEnabled: next.radioEnabled,
      settings: mergeSettings(community.settings ?? {}, next)
    };

    update.mutate(input, {
      onSuccess: () => toast({ title: "Settings saved", variant: "success" })
    });
  }

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Settings & branding"
        description="Manage branding, server info, links, and access."
      />

      {!canUpdate ? (
        <Forbidden
          requiredPermission="cms.community.update"
          description="You can view these settings, but only owners and staff with the community update permission can change them."
        />
      ) : null}

      <form onSubmit={handleSubmit} noValidate>
        <fieldset disabled={!canUpdate} className="contents">
          <Stack gap="lg">
            {update.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save changes</AlertTitle>
                <AlertDescription>{errorMessage(update.error)}</AlertDescription>
              </Alert>
            ) : null}

            <Card>
              <CardHeader>
                <CardTitle>General</CardTitle>
              </CardHeader>
              <CardContent>
                <Stack gap="md">
                  <Field required error={errors.name}>
                    <FieldLabel>Community name</FieldLabel>
                    <FieldControl>
                      <Input
                        value={values.name}
                        onChange={(e) => setField("name", e.target.value)}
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
                        onChange={(e) => setField("shortName", e.target.value)}
                        placeholder="LCRP"
                        maxLength={24}
                      />
                    </FieldControl>
                    <FieldDescription>Shown where the full name won't fit.</FieldDescription>
                  </Field>
                  <Field error={errors.description}>
                    <FieldLabel>Description</FieldLabel>
                    <FieldControl>
                      <Textarea
                        value={values.description}
                        onChange={(e) => setField("description", e.target.value)}
                        placeholder="Serious roleplay across Liberty County — police, fire, EMS, and civilians."
                        maxLength={1000}
                        rows={4}
                      />
                    </FieldControl>
                  </Field>
                </Stack>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Branding</CardTitle>
              </CardHeader>
              <CardContent>
                <Stack gap="md">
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
                <CardTitle>Server &amp; links</CardTitle>
              </CardHeader>
              <CardContent>
                <Stack gap="md">
                  <Field error={errors.erlcServerCode}>
                    <FieldLabel>ER:LC server code</FieldLabel>
                    <FieldControl>
                      <Input
                        value={values.erlcServerCode}
                        onChange={(e) => setField("erlcServerCode", e.target.value)}
                        placeholder="LCRP1"
                      />
                    </FieldControl>
                  </Field>
                  <Field error={errors.discordInviteUrl}>
                    <FieldLabel>Discord invite URL</FieldLabel>
                    <FieldControl>
                      <Input
                        value={values.discordInviteUrl}
                        onChange={(e) => setField("discordInviteUrl", e.target.value)}
                        placeholder="https://discord.gg/libertycounty"
                        inputMode="url"
                      />
                    </FieldControl>
                  </Field>
                  <Field error={errors.website}>
                    <FieldLabel>Website</FieldLabel>
                    <FieldControl>
                      <Input
                        value={values.website}
                        onChange={(e) => setField("website", e.target.value)}
                        placeholder="https://libertycountyrp.com"
                        inputMode="url"
                      />
                    </FieldControl>
                  </Field>
                  <Field error={errors.twitter}>
                    <FieldLabel>X (Twitter)</FieldLabel>
                    <FieldControl>
                      <Input
                        value={values.twitter}
                        onChange={(e) => setField("twitter", e.target.value)}
                        placeholder="https://x.com/libertycountyrp"
                        inputMode="url"
                      />
                    </FieldControl>
                  </Field>
                  <Field error={errors.youtube}>
                    <FieldLabel>YouTube</FieldLabel>
                    <FieldControl>
                      <Input
                        value={values.youtube}
                        onChange={(e) => setField("youtube", e.target.value)}
                        placeholder="https://youtube.com/@libertycountyrp"
                        inputMode="url"
                      />
                    </FieldControl>
                  </Field>
                  <Field error={errors.region}>
                    <FieldLabel>Region</FieldLabel>
                    <FieldControl>
                      <Input
                        value={values.region}
                        onChange={(e) => setField("region", e.target.value)}
                        placeholder="North America"
                      />
                    </FieldControl>
                  </Field>
                  <Field>
                    <FieldLabel>Timezone</FieldLabel>
                    <Select value={values.timezone} onValueChange={(value) => setField("timezone", value)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {timezoneOptions.map((tz) => (
                          <SelectItem key={tz} value={tz}>
                            {tz}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </Stack>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Access</CardTitle>
              </CardHeader>
              <CardContent>
                <Field>
                  <FieldLabel>Who can join</FieldLabel>
                  <Select
                    value={values.accessMode}
                    onValueChange={(value) => setField("accessMode", value as CommunityFieldValues["accessMode"])}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {accessModeOptions.map((option) => (
                        <SelectItem key={option} value={option}>
                          {accessModeLabel[option]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>{accessModeDescription[values.accessMode]}</FieldDescription>
                </Field>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Apps</CardTitle>
                <CardDescription>
                  Turning an app off hides it from everyone, including you. Nothing is deleted.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Stack gap="md">
                  <AppSwitch
                    label="CAD"
                    description="Dispatch, units, calls and live game server data."
                    checked={values.cadEnabled}
                    onChange={(checked) => setField("cadEnabled", checked)}
                  />
                  <AppSwitch
                    label="Radio"
                    description="Voice channels. Turning it off disconnects anyone in one."
                    checked={values.radioEnabled}
                    onChange={(checked) => setField("radioEnabled", checked)}
                  />
                </Stack>
              </CardContent>
            </Card>

            {canUpdate ? (
              <div className="flex items-center justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    edit(saved);
                    setErrors({});
                  }}
                  disabled={update.isPending || !dirty}
                >
                  Reset
                </Button>
                <Button type="submit" loading={update.isPending} disabled={!dirty}>
                  Save changes
                </Button>
              </div>
            ) : null}
          </Stack>
        </fieldset>
      </form>
    </Stack>
  );
}
