import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Container,
  DepartmentPlate,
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

import { ArrowLeft, ArrowRight } from "lucide-react";

import { AppHeader } from "../../components/app-header";
import { useCreateCommunity } from "../../lib/communities";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { errorMessage } from "@open8/api-client";
import { api, type CommunityTemplateSummary, type CreateCommunityInput } from "../../lib/api";
import {
  AccentColorField,
  AppSwitch,
  type CommunityFieldErrors,
  type CommunityFieldValues,
  emptyCommunityValues,
  accessModeDescription,
  accessModeOptions,
  hasErrors,
  timezoneOptions,
  validateCommunityFields
} from "./community-form";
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

/** What a template adds besides its departments. */
function templateExtras(template: CommunityTemplateSummary) {
  const ranks =
    template.communityRankCount + template.departments.reduce((sum, d) => sum + d.rankCount, 0);
  const extras = [
    ranks > 0 && `${ranks} ranks`,
    template.recordTypes.length > 0 && `${template.recordTypes.length} record types`,
    template.datasetCount > 0 && "a penal code and 10-codes",
    template.licenseTypeCount > 0 &&
      `${template.licenseTypeCount} license ${template.licenseTypeCount === 1 ? "type" : "types"}`
  ].filter((extra) => extra !== false);
  return `Comes with ${new Intl.ListFormat("en").format(extras)}.`;
}

/** One way to start, in the first step. */
function Choice({
  title,
  description,
  template,
  onSelect
}: {
  title: string;
  description: string;
  template?: CommunityTemplateSummary;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className="flex w-full items-center gap-4 px-5 py-4 text-left outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 font-semibold">
            {title}
            {template?.departments.map((department) => (
              <DepartmentPlate key={department.name} department={department} />
            ))}
          </span>
          <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
          {template ? (
            <span className="mt-1 block text-sm text-muted-foreground">{templateExtras(template)}</span>
          ) : null}
        </span>
        <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}

/** First-time setup, shown to the account named as owner in the server's environment. */
export function CommunitySetupPage() {
  const navigate = useNavigate();
  const create = useCreateCommunity();
  const [values, setValues] = useState<CommunityFieldValues>(emptyCommunityValues);
  const [errors, setErrors] = useState<CommunityFieldErrors>({});
  useUnsavedChanges(values !== emptyCommunityValues);
  // Both the step and the template live in the URL, so the browser's Back button works.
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
          <Container className="max-w-2xl py-8">
            <PageHeader
              title="Set up your community"
              description="Pick what to start with. You can change all of it later."
              className="mb-6"
            />
            <Card>
              <ul className="divide-y divide-border">
                {(templates ?? []).map((template) => (
                  <Choice
                    key={template.key}
                    title={template.name}
                    description={template.description}
                    template={template}
                    onSelect={() => startFrom(template.key)}
                  />
                ))}
                <Choice
                  title="Start empty"
                  description="No departments, ranks or records. You add them yourself."
                  onSelect={() => startFrom(null)}
                />
              </ul>
            </Card>
          </Container>
        </main>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <AppHeader />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Container className="max-w-2xl py-8">
          <PageHeader
            breadcrumb={
              <button
                type="button"
                onClick={() => setParams({})}
                className="inline-flex items-center gap-1.5 self-start rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowLeft aria-hidden className="size-4" />
                {selectedTemplate?.name ?? "Start empty"}
              </button>
            }
            title="Community details"
            className="mb-6"
          />

          <form onSubmit={handleSubmit} noValidate>
            <Stack gap="lg">
              {create.isError ? (
                <Alert variant="destructive">
                  <AlertTitle>Couldn't set up the community</AlertTitle>
                  <AlertDescription>{errorMessage(create.error)}</AlertDescription>
                </Alert>
              ) : null}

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

              <Button type="submit" loading={create.isPending} className="self-start">
                Finish setup
              </Button>
            </Stack>
          </form>
        </Container>
      </main>
    </div>
  );
}
