import { useId, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import type { CommunityAccessMode } from "@open8/types";
import {
  Button,
  Card,
  Forbidden,
  PageHeader,
  RadioGroup,
  RadioGroupItem,
  SaveBar,
  Stack,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { api } from "../../lib/api";
import { useApplicationForms } from "../../lib/applications";
import { useUpdateCommunity } from "../../lib/communities";
import { invalidateCommunity } from "../../lib/query-keys";
import { useDraft } from "../../lib/use-draft";
import { useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";

const choices: { mode: CommunityAccessMode; label: string; description: string }[] = [
  {
    mode: "application",
    label: "They apply and staff decide",
    description: "People fill in a form, and staff accept or deny them."
  },
  {
    mode: "public",
    label: "Anyone can join",
    description: "Whoever signs in to this site can become a member."
  },
  {
    mode: "private",
    label: "Only people you add",
    description: "Nobody can ask to join."
  }
];

const linkClass =
  "rounded-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function JoiningPage() {
  const { community, viewer } = useCommunityContext();
  const { toast } = useToast();
  const id = useId();
  const update = useUpdateCommunity();
  const { draft, edit, discard, dirty } = useDraft({ accessMode: community.accessMode });
  useUnsavedChanges(dirty);

  if (!viewer.canUpdate) {
    return <Forbidden description="You don't have permission to change how people join." />;
  }

  function save(event: FormEvent) {
    event.preventDefault();
    update.mutate(draft, {
      onSuccess: () => toast({ title: "Changes saved", variant: "success" }),
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <Stack gap="lg" className="max-w-2xl">
      <PageHeader title="Joining" />
      <form onSubmit={save}>
        <Stack gap="lg">
          <Card>
            <h2 id={`${id}-title`} className="px-5 pt-5 text-[17px] font-semibold leading-6">
              How do people get in?
            </h2>
            <RadioGroup
              aria-labelledby={`${id}-title`}
              value={draft.accessMode}
              onValueChange={(mode) => edit({ accessMode: mode as CommunityAccessMode })}
              className="gap-0 divide-y divide-border pt-2"
            >
              {choices.map(({ mode, label, description }) => (
                <div key={mode}>
                  <label htmlFor={`${id}-${mode}`} className="flex cursor-pointer gap-3 px-5 py-4">
                    <RadioGroupItem
                      id={`${id}-${mode}`}
                      value={mode}
                      aria-describedby={`${id}-${mode}-description`}
                      aria-label={label}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="min-w-0 text-sm">
                      <span className="block font-semibold">{label}</span>
                      <span id={`${id}-${mode}-description`} className="block text-muted-foreground">
                        {description}
                      </span>
                    </span>
                  </label>
                  {mode === "application" && draft.accessMode === "application" ? <JoinForm /> : null}
                </div>
              ))}
            </RadioGroup>
          </Card>

          {viewer.canManageMembers ? (
            <p className="text-sm text-muted-foreground">
              Whatever you choose, you can always{" "}
              <Link to="/add-members" className={`${linkClass} text-foreground`}>
                add people or send them a join link
              </Link>
              .
            </p>
          ) : null}

          <SaveBar dirty={dirty} saving={update.isPending} onDiscard={discard} />
        </Stack>
      </form>
    </Stack>
  );
}

/** The form people fill in to join, or a way to make one. */
function JoinForm() {
  const { viewer } = useCommunityContext();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const forms = useApplicationForms({ enabled: viewer.canReadApplications });
  const makeForm = useMutation({
    mutationFn: api.createStarterForm,
    onSuccess: () => invalidateCommunity(queryClient)
  });

  // Without the permission to read forms there's nothing to say about them.
  if (!forms.data) return null;

  const open = forms.data.filter(({ kind, status }) => kind === "community" && status === "open");
  return (
    <div className="-mt-1 pb-4 pl-12 pr-5 text-sm">
      {open.length > 0 ? (
        <p>
          {open.length === 1 ? "The form: " : "The forms: "}
          {open.map((form, index) => (
            <span key={form.id}>
              {index > 0 ? ", " : null}
              <Link to={`/applications/${form.slug}`} className={linkClass}>
                {form.title}
              </Link>
            </span>
          ))}
        </p>
      ) : (
        <>
          <p className="text-warning">People can't apply yet, because no form for joining is open.</p>
          {viewer.canManageApplications ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              loading={makeForm.isPending}
              onClick={() =>
                makeForm.mutate(undefined, {
                  onSuccess: () =>
                    toast({
                      title: "Starter form made",
                      description: "It's open. Change its questions whenever you like.",
                      variant: "success"
                    }),
                  onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
                })
              }
            >
              Make a starter form
            </Button>
          ) : (
            <p className="text-muted-foreground">Ask someone who manages applications to open one.</p>
          )}
        </>
      )}
    </div>
  );
}
