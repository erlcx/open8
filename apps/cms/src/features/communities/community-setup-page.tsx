import { useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ClipboardList,
  Database,
  FilePlus2,
  IdCard,
  ShieldCheck,
  Sparkles
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Container,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  IMAGE_ASPECTS,
  ImageUpload,
  Input,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack
} from "@open8/ui";

import { AppHeader } from "../../components/app-header";
import { useCreateCommunity } from "../../lib/communities";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { errorMessage } from "@open8/api-client";
import { api, type CommunityTemplateSummary, type CreateCommunityInput } from "../../lib/api";
import { AccentColorField, AppSwitch, type CommunityFieldErrors, type CommunityFieldValues, emptyCommunityValues, accessModeDescription, accessModeOptions, hasErrors, timezoneOptions, validateCommunityFields } from "./community-form";
import { communityAccessModeLabels as accessModeLabel } from "@open8/types";

/** The browser's timezone when the settings page offers it. */
function localTimezone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return timezoneOptions.includes(zone) ? zone : "UTC";
}

function trimmedOrUndefined(value: string) {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** Plain-language "what this template adds" rows, built from the API summary. */
function templateFeatures(template: CommunityTemplateSummary): { icon: ReactNode; text: string }[] {
  const totalRanks =
    template.communityRankCount + template.departments.reduce((sum, d) => sum + d.rankCount, 0);
  const rows: { icon: ReactNode; text: string }[] = [];
  if (template.departments.length > 0) {
    rows.push({
      icon: <Building2 aria-hidden className="size-4" />,
      text: `${template.departments.length} ${template.departments.length === 1 ? "department" : "departments"} — ${template.departments.map((d) => d.name).join(", ")}`
    });
  }
  if (totalRanks > 0) {
    rows.push({ icon: <ShieldCheck aria-hidden className="size-4" />, text: `${totalRanks} ranks with default insignia` });
  }
  if (template.recordTypes.length > 0) {
    rows.push({
      icon: <ClipboardList aria-hidden className="size-4" />,
      text: `${template.recordTypes.length} record types (${template.recordTypes.join(", ")})`
    });
  }
  if (template.datasetCount > 0) {
    rows.push({ icon: <Database aria-hidden className="size-4" />, text: "Penal code + 10-codes" });
  }
  if (template.licenseTypeCount > 0) {
    rows.push({
      icon: <IdCard aria-hidden className="size-4" />,
      text: `${template.licenseTypeCount} license types`
    });
  }
  return rows;
}

/** A big clickable card in the first-step chooser. */
function ChoiceCard({
  icon,
  title,
  description,
  features,
  onSelect
}: {
  icon: ReactNode;
  title: string;
  description: string;
  features?: { icon: ReactNode; text: string }[];
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="group flex h-full flex-col gap-3 border border-border bg-card p-5 text-left transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:size-5">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="font-semibold">{title}</p>
        </div>
        <ArrowRight
          aria-hidden
          className="ml-auto size-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-foreground"
        />
      </div>
      <p className="text-sm text-muted-foreground">{description}</p>
      {features && features.length > 0 ? (
        <ul className="mt-auto space-y-1.5 pt-1">
          {features.map((feature) => (
            <li key={feature.text} className="flex items-start gap-2 text-xs text-muted-foreground [&_svg]:mt-0.5 [&_svg]:shrink-0 [&_svg]:text-primary">
              {feature.icon}
              <span>{feature.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </button>
  );
}

/** The compact "starting from …" banner shown above the details form. */
function SelectedTemplateBanner({
  template,
  onChange
}: {
  template: CommunityTemplateSummary | null;
  onChange: () => void;
}) {
  return (
    <Card>
      <CardContent className="flex flex-wrap items-start justify-between gap-3 py-4">
        <div className="flex items-start gap-3">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:size-5">
            {template ? <Sparkles aria-hidden /> : <FilePlus2 aria-hidden />}
          </span>
          <div>
            <p className="text-sm font-medium">
              {template ? `Starting from: ${template.name}` : "Starting from scratch"}
            </p>
            <p className="text-sm text-muted-foreground">
              {template
                ? "Its departments, ranks, and records are added when you finish setup — all editable after."
                : "An empty community. Set up departments, ranks, and records yourself."}
            </p>
            {template ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {templateFeatures(template).map((feature) => (
                  <Badge key={feature.text} variant="neutral">
                    {feature.text}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onChange}>
          Change
        </Button>
      </CardContent>
    </Card>
  );
}

/** First-time setup, shown to the account named as owner in the server's environment. */
export function CommunitySetupPage() {
  const navigate = useNavigate();
  const create = useCreateCommunity();
  const [values, setValues] = useState<CommunityFieldValues>(emptyCommunityValues);
  const [errors, setErrors] = useState<CommunityFieldErrors>({});
  useUnsavedChanges(values !== emptyCommunityValues);
  /*
    First choose scratch/template (Discord-style), then fill in the details. Both
    the step and the chosen template live in the URL: the browser's Back button is
    the one people reach for on a two-step wizard, and held in component state it
    left the page entirely.
  */
  const [params, setParams] = useSearchParams();
  const step = params.get("step") ?? "choose";
  // Null = start from an empty community.
  const templateKey = params.get("template");
  const { data: templates } = useQuery({
    queryKey: ["community-templates"],
    queryFn: () => api.listCommunityTemplates()
  });
  const selectedTemplate = templates?.find((t) => t.key === templateKey) ?? null;

  // Both params in one call: of two updates in the same tick, only the last one sticks.
  function startFrom(template: string | null) {
    setParams(template ? { step: "details", template } : { step: "details" });
  }

  function setField<K extends keyof CommunityFieldValues>(key: K, value: CommunityFieldValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const validation = validateCommunityFields(values);
    setErrors(validation);
    if (hasErrors(validation)) {
      return;
    }

    const input: CreateCommunityInput = {
      name: values.name.trim(),
      logoUrl: trimmedOrUndefined(values.logoUrl),
      accentColor: trimmedOrUndefined(values.accentColor),
      timezone: localTimezone(),
      accessMode: values.accessMode,
      cadEnabled: values.cadEnabled,
      radioEnabled: values.radioEnabled,
      communityTemplateKey: templateKey ?? undefined
    };

    create.mutate(input, {
      // What still needs setting up on the server.
      onSuccess: () => navigate("/status", { ...alreadySaved, replace: true })
    });
  }

  if (step === "choose") {
    return (
      <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
        <AppHeader />
        <main className="min-h-0 flex-1 overflow-y-auto">
          <Container className="max-w-4xl py-8">
            <PageHeader
              title="Set up your community"
              description="Choose how you'd like to start. You'll be the owner and can change anything afterwards."
              className="mb-8"
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <ChoiceCard
                icon={<FilePlus2 aria-hidden />}
                title="Start from scratch"
                description="An empty community with just the Owner and Everyone ranks. You'll set up departments, ranks, and records yourself."
                onSelect={() => startFrom(null)}
              />
              {(templates ?? []).map((template) => (
                <ChoiceCard
                  key={template.key}
                  icon={<Sparkles aria-hidden />}
                  title={template.name}
                  description={template.description}
                  features={templateFeatures(template)}
                  onSelect={() => startFrom(template.key)}
                />
              ))}
            </div>
          </Container>
        </main>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <AppHeader />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Container className="max-w-3xl py-8">
          <Button variant="ghost" size="sm" className="mb-4" onClick={() => setParams({})}>
            <ArrowLeft aria-hidden />
            Back to templates
          </Button>

          <PageHeader
            title="Community details"
            description="You can change all of this later, and add the rest, in settings."
            className="mb-8"
          />

          <form onSubmit={handleSubmit} noValidate>
            <Stack gap="lg">
              {create.isError ? (
                <Alert variant="destructive">
                  <AlertTitle>Couldn't set up the community</AlertTitle>
                  <AlertDescription>{errorMessage(create.error)}</AlertDescription>
                </Alert>
              ) : null}

              <SelectedTemplateBanner template={selectedTemplate} onChange={() => setParams({})} />

              <Card>
                <CardHeader>
                  <CardTitle>Community</CardTitle>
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
                    <Field error={errors.logoUrl}>
                      <FieldLabel>Logo</FieldLabel>
                      <ImageUpload
                        value={values.logoUrl || null}
                        onChange={(url) => setField("logoUrl", url ?? "")}
                        upload={api.uploadImage}
                        aspect={IMAGE_ASPECTS.square}
                        cropTitle="Crop logo"
                      />
                    </Field>
                    <AccentColorField
                      value={values.accentColor}
                      onChange={(value) => setField("accentColor", value)}
                      error={errors.accentColor}
                    />
                    <Field>
                      <FieldLabel>Who can join</FieldLabel>
                      <Select
                        value={values.accessMode}
                        onValueChange={(value) =>
                          setField("accessMode", value as CommunityFieldValues["accessMode"])
                        }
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
                  </Stack>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Apps</CardTitle>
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
                      description="Voice channels. Needs a LiveKit voice server."
                      checked={values.radioEnabled}
                      onChange={(checked) => setField("radioEnabled", checked)}
                    />
                  </Stack>
                </CardContent>
              </Card>

              <div className="flex justify-end gap-2">
                <Button type="submit" loading={create.isPending}>
                  Finish setup
                </Button>
              </div>
            </Stack>
          </form>
        </Container>
      </main>
    </div>
  );
}
