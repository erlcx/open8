import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import type { CommunityAccessMode, DepartmentTemplate } from "@open8/types";
import { errorMessage } from "@open8/api-client";
import { useSession } from "@open8/app-shell";
import {
  accentVariables,
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  Checkbox,
  CommunityCrest,
  Container,
  DepartmentPlate,
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  IMAGE_ASPECTS,
  ImageUpload,
  Input,
  LoadingState,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack
} from "@open8/ui";

import { AppHeader } from "../../components/app-header";
import { api } from "../../lib/api";
import { useCreateCommunity } from "../../lib/communities";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { AccentColorField } from "./community-form";
import { IdCard } from "./id-card";

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

interface Answers {
  name: string;
  shortName: string;
  logoUrl: string | null;
  accentColor: string;
  /** Keys of the ticked departments. */
  departments: string[];
  /** Departments that were renamed, by key. Kept when one is unticked. */
  renamed: Record<string, { name: string; shortName: string }>;
  /** Null until chosen: the first department's highest rank is suggested then. */
  spot: { department: string; rank: string } | "none" | null;
  accessMode: CommunityAccessMode;
}

const START: Answers = {
  name: "",
  shortName: "",
  logoUrl: null,
  accentColor: "",
  departments: ["police", "fire"],
  renamed: {},
  spot: null,
  accessMode: "application"
};

const waysIn: { mode: CommunityAccessMode; label: string; text: string }[] = [
  {
    mode: "application",
    label: "They apply and your staff decide",
    text: "We make a short form for you. You can change its questions."
  },
  { mode: "public", label: "Anyone can join", text: "Everyone who signs in can become a member." },
  {
    mode: "private",
    label: "Only people you add",
    text: "You add them by Roblox name, or send them a link."
  }
];

type StepKey = "name" | "departments" | "spot" | "joining";

/** First-time setup, shown to the account named as owner in the server's environment. */
export function CommunitySetupPage() {
  const navigate = useNavigate();
  const { data: session } = useSession();
  const create = useCreateCommunity();
  const templates = useQuery({
    queryKey: ["department-templates"],
    queryFn: () => api.listDepartmentTemplates()
  });
  const [answers, setAnswers] = useState(START);
  const [showErrors, setShowErrors] = useState(false);
  useUnsavedChanges(answers !== START);

  const change = (changes: Partial<Answers>) => setAnswers((current) => ({ ...current, ...changes }));

  const chosen = (templates.data ?? [])
    .filter(({ key }) => answers.departments.includes(key))
    .map((template) => ({ ...template, ...answers.renamed[template.key] }));
  const spot = resolveSpot(answers.spot, chosen);

  const nameErrors = checkName(answers);
  const departmentErrors = checkDepartments(chosen);

  // The step is in the address, so the browser's Back button works. After a reload the
  // answers are gone, and it starts over.
  const [params, setParams] = useSearchParams();
  const steps: StepKey[] = ["name", "departments", ...(chosen.length > 0 ? ["spot" as const] : []), "joining"];
  const wanted = steps.indexOf(params.get("step") as StepKey);
  const furthest = hasErrors(nameErrors) ? 0 : hasErrors(departmentErrors) ? 1 : steps.length - 1;
  const position = Math.min(Math.max(wanted, 0), furthest);
  const step = steps[position];

  function goTo(target: number) {
    setShowErrors(false);
    setParams({ step: steps[target] });
  }

  async function finish() {
    try {
      await create.mutateAsync({
        name: answers.name.trim(),
        shortName: answers.shortName.trim() || null,
        logoUrl: answers.logoUrl ?? undefined,
        accentColor: answers.accentColor.trim() || null,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        accessMode: answers.accessMode,
        departments: chosen.map(({ key, name, shortName }) => ({
          template: key,
          name: name.trim(),
          shortName: shortName.trim()
        })),
        owner: answers.spot === "none" ? null : spot
      });
      navigate("/", { ...alreadySaved, replace: true });
    } catch {
      // Shown above the button.
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const errors = step === "name" ? nameErrors : step === "departments" ? departmentErrors : {};
    if (hasErrors(errors)) {
      setShowErrors(true);
      return;
    }
    if (step === "joining") return void finish();
    // Seen and accepted, even if it was only the suggestion.
    if (step === "spot") change({ spot });
    goTo(position + 1);
  }

  const question: Record<StepKey, { title: string; content: ReactNode; aside?: ReactNode }> = {
    name: {
      title: "What's your community called?",
      content: (
        <NameStep answers={answers} errors={showErrors ? nameErrors : {}} onChange={change} />
      ),
      aside: <SignInPreview {...answers} />
    },
    departments: {
      title: "Which departments do you run?",
      content: templates.isPending ? (
        <LoadingState label="Loading departments…" />
      ) : templates.isError ? (
        <ErrorState description={errorMessage(templates.error)} onRetry={() => templates.refetch()} />
      ) : (
        <DepartmentsStep
          templates={templates.data}
          answers={answers}
          errors={showErrors ? departmentErrors : {}}
          onChange={change}
        />
      )
    },
    spot: {
      title: "What's your spot?",
      content: spot ? (
        <SpotStep departments={chosen} spot={spot} onChange={(next) => change({ spot: next })} />
      ) : null,
      aside: spot ? (
        <OwnCard
          name={session?.account.displayName ?? session?.user.name ?? "You"}
          imageUrl={session?.user.image ?? null}
          department={chosen.find(({ key }) => key === spot.department)!}
          rank={spot.rank}
        />
      ) : null
    },
    joining: {
      title: "How do people get in?",
      content: (
        <Stack gap="md">
          <JoiningStep value={answers.accessMode} onChange={(accessMode) => change({ accessMode })} />
          {create.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Couldn't create your community</AlertTitle>
              <AlertDescription>{errorMessage(create.error)}</AlertDescription>
            </Alert>
          ) : null}
        </Stack>
      )
    }
  };
  const { title, content, aside } = question[step];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <AppHeader />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Container className="grid max-w-5xl items-start gap-x-12 gap-y-8 py-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:py-14">
          <form onSubmit={handleSubmit} noValidate className="flex min-w-0 flex-col gap-6">
            <div>
              <p className="mb-2 text-sm text-muted-foreground">
                Step {position + 1} of {steps.length}
              </p>
              <Question key={step} title={title} />
            </div>
            {content}
            <div className="flex items-center gap-3">
              {position > 0 ? (
                <Button type="button" variant="ghost" className="-ml-4" onClick={() => goTo(position - 1)}>
                  <ArrowLeft aria-hidden />
                  Back
                </Button>
              ) : null}
              <Button
                type="submit"
                loading={create.isPending}
                disabled={step === "departments" && !templates.data}
              >
                {step === "joining" ? "Create community" : "Continue"}
              </Button>
              {step === "spot" ? (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    change({ spot: "none" });
                    goTo(position + 1);
                  }}
                >
                  Skip
                </Button>
              ) : null}
            </div>
          </form>
          {aside}
        </Container>
      </main>
    </div>
  );
}

/** Focused when it appears, so a screen reader reads out each new question. */
function Question({ title }: { title: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <h1 ref={heading} tabIndex={-1} className="text-[28px] font-bold leading-9 outline-none">
      {title}
    </h1>
  );
}

function NameStep({
  answers,
  errors,
  onChange
}: {
  answers: Answers;
  errors: Record<string, string>;
  onChange: (changes: Partial<Answers>) => void;
}) {
  return (
    <Card className="p-5">
      <Stack gap="lg">
        <Field required error={errors.name}>
          <FieldLabel>Name</FieldLabel>
          <FieldControl>
            <Input
              value={answers.name}
              onChange={(event) => onChange({ name: event.target.value })}
              placeholder="Liberty County Roleplay"
              maxLength={120}
              autoComplete="off"
            />
          </FieldControl>
        </Field>
        <Field>
          <FieldLabel>Short name</FieldLabel>
          <FieldControl>
            <Input
              value={answers.shortName}
              onChange={(event) => onChange({ shortName: event.target.value })}
              placeholder="LCRP"
              maxLength={24}
              autoComplete="off"
              className="max-w-40"
            />
          </FieldControl>
        </Field>
        <Field>
          <FieldLabel>Logo</FieldLabel>
          <ImageUpload
            value={answers.logoUrl}
            onChange={(logoUrl) => onChange({ logoUrl })}
            upload={api.uploadImage}
            aspect={IMAGE_ASPECTS.square}
            cropTitle="Crop logo"
          />
        </Field>
        <AccentColorField
          value={answers.accentColor}
          onChange={(accentColor) => onChange({ accentColor })}
          error={errors.accentColor}
        />
      </Stack>
    </Card>
  );
}

/** What members see when they sign in. Only a picture of it: nothing in it can be used. */
function SignInPreview({ name, logoUrl, accentColor }: Answers) {
  const color = HEX_COLOR.test(accentColor.trim()) ? accentColor.trim() : null;
  const shown = name.trim() || "Liberty County Roleplay";
  return (
    <div aria-hidden className="hidden lg:block">
      <p className="mb-3 text-sm text-muted-foreground">Your sign-in page</p>
      <div
        className="rounded-lg bg-card px-8 py-12"
        style={color ? (accentVariables(color) as CSSProperties) : undefined}
      >
        <CommunityCrest name={shown} logoUrl={logoUrl} className="size-16 rounded-lg text-3xl" />
        <p className="mt-6 text-balance break-words font-display text-2xl font-bold leading-[30px]">{shown}</p>
        <p className="mt-1 text-muted-foreground">Sign in with the Roblox account you play on.</p>
        <span className="mt-6 flex h-10 items-center justify-center rounded bg-primary font-semibold text-primary-foreground">
          Continue with Roblox
        </span>
      </div>
    </div>
  );
}

function DepartmentsStep({
  templates,
  answers: { departments, renamed },
  errors,
  onChange
}: {
  templates: DepartmentTemplate[];
  answers: Answers;
  errors: Record<string, string>;
  onChange: (changes: Partial<Answers>) => void;
}) {
  return (
    <Card>
      <ul className="divide-y divide-border">
        {templates.map((template) => {
          const { key } = template;
          const ticked = departments.includes(key);
          const names = renamed[key] ?? { name: template.name, shortName: template.shortName };
          const rename = (changes: Partial<typeof names>) =>
            onChange({ renamed: { ...renamed, [key]: { ...names, ...changes } } });
          return (
            <li key={key}>
              <label className="flex cursor-pointer items-center gap-3 px-5 py-4">
                <Checkbox
                  checked={ticked}
                  onCheckedChange={(checked) =>
                    onChange({
                      departments: checked
                        ? [...departments, key]
                        : departments.filter((other) => other !== key)
                    })
                  }
                />
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 break-words font-semibold">{names.name.trim() || template.name}</span>
                  <DepartmentPlate
                    department={{
                      name: names.name,
                      shortName: names.shortName.trim() || template.shortName,
                      color: template.color
                    }}
                  />
                </span>
                <span className="shrink-0 text-sm text-muted-foreground">{template.ranks.length} ranks</span>
              </label>
              {ticked ? (
                <div className="grid gap-4 px-5 pb-5 sm:grid-cols-[minmax(0,1fr)_8rem] sm:pl-12">
                  <Field required error={errors[`${key}.name`]}>
                    <FieldLabel>Name</FieldLabel>
                    <FieldControl>
                      <Input
                        value={names.name}
                        onChange={(event) => rename({ name: event.target.value })}
                        maxLength={120}
                      />
                    </FieldControl>
                  </Field>
                  <Field required error={errors[`${key}.shortName`]}>
                    <FieldLabel>Short name</FieldLabel>
                    <FieldControl>
                      <Input
                        value={names.shortName}
                        onChange={(event) => rename({ shortName: event.target.value })}
                        maxLength={24}
                      />
                    </FieldControl>
                  </Field>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function SpotStep({
  departments,
  spot,
  onChange
}: {
  departments: DepartmentTemplate[];
  spot: { department: string; rank: string };
  onChange: (spot: { department: string; rank: string }) => void;
}) {
  const ranks = departments.find(({ key }) => key === spot.department)!.ranks;
  return (
    <Card className="p-5">
      <Stack gap="lg">
        <Field>
          <FieldLabel>Department</FieldLabel>
          <Select
            value={spot.department}
            onValueChange={(key) =>
              onChange({
                department: key,
                rank: departments.find((department) => department.key === key)!.ranks[0].name
              })
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {departments.map(({ key, name }) => (
                <SelectItem key={key} value={key}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel>Rank</FieldLabel>
          <Select value={spot.rank} onValueChange={(rank) => onChange({ ...spot, rank })}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ranks.map(({ name }) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </Stack>
    </Card>
  );
}

function OwnCard({
  name,
  imageUrl,
  department,
  rank
}: {
  name: string;
  imageUrl: string | null;
  department: DepartmentTemplate;
  rank: string;
}) {
  return (
    <div>
      <p className="mb-3 text-sm text-muted-foreground">Your card</p>
      <IdCard
        name={name}
        imageUrl={imageUrl}
        staffRank={{ name: "Owner", iconUrl: null }}
        departments={[
          {
            ...department,
            id: department.key,
            callsign: firstCallsign(department.callsignFormat),
            rank: department.ranks.find((other) => other.name === rank) ?? null
          }
        ]}
      />
    </div>
  );
}

function JoiningStep({
  value,
  onChange
}: {
  value: CommunityAccessMode;
  onChange: (value: CommunityAccessMode) => void;
}) {
  return (
    <Card>
      <RadioGroup
        aria-label="How do people get in?"
        value={value}
        onValueChange={(mode) => onChange(mode as CommunityAccessMode)}
        className="gap-0 divide-y divide-border"
      >
        {waysIn.map(({ mode, label, text }) => (
          <label key={mode} className="flex cursor-pointer items-start gap-3 px-5 py-4">
            <RadioGroupItem value={mode} className="mt-1 shrink-0" />
            <span>
              <span className="block font-semibold">{label}</span>
              <span className="block text-sm text-muted-foreground">{text}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
    </Card>
  );
}

/** What the owner chose, or a suggestion while they haven't or can't have it any more. */
function resolveSpot(spot: Answers["spot"], departments: DepartmentTemplate[]) {
  if (departments.length === 0) return null;
  if (spot !== null && spot !== "none" && departments.some(({ key }) => key === spot.department)) {
    return spot;
  }
  return { department: departments[0].key, rank: departments[0].ranks[0].name };
}

/** "1A-NN" → "1A-01", which is what the first person in a department gets. */
function firstCallsign(format: string) {
  const last = format.lastIndexOf("N");
  return [...format].map((char, index) => (char === "N" ? (index === last ? "1" : "0") : char)).join("");
}

const hasErrors = (errors: Record<string, string>) => Object.keys(errors).length > 0;

function checkName({ name, accentColor }: Answers) {
  const errors: Record<string, string> = {};
  if (name.trim().length < 2) errors.name = "Give your community a name.";
  if (accentColor.trim() && !HEX_COLOR.test(accentColor.trim())) {
    errors.accentColor = "Use a hex color like #2563eb.";
  }
  return errors;
}

function checkDepartments(departments: DepartmentTemplate[]) {
  const errors: Record<string, string> = {};
  const names = departments.map(({ name }) => name.trim());
  departments.forEach(({ key, shortName }, index) => {
    if (names[index].length < 2) errors[`${key}.name`] = "Give it a name.";
    else if (names.indexOf(names[index]) < index) {
      errors[`${key}.name`] = "Another department already has this name.";
    }
    if (!shortName.trim()) errors[`${key}.shortName`] = "Give it a short name.";
  });
  return errors;
}
