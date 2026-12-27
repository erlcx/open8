import { useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardTitle,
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
  RankInsignia,
  SaveBar,
  Stack,
  useToast
} from "@open8/ui";
import { errorMessage, isForbidden } from "@open8/api-client";

import { BackLink } from "@open8/app-shell";
import { DeleteSection } from "../../components/delete-section";
import { api, type ListedRank } from "../../lib/api";
import { useDepartment } from "../../lib/departments";
import {
  useCreateRank,
  useDeleteRank,
  useGrantablePermissions,
  useRanks,
  useUpdateRank
} from "../../lib/ranks";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { useViewAs } from "../communities/view-as-context";
import { deleteRankConsequence } from "./rank-actions-menu";
import { inCatalogOrder, type RankScope } from "./rank-permissions";
import { RankPermissionEditor } from "./rank-permission-editor";

/** One of a department's ranks, or a new one for it. */
export function DepartmentRankPage() {
  const { departmentId: ref = "" } = useParams();
  const department = useDepartment(ref);

  if (department.isPending) return <LoadingState label="Loading rank…" />;
  if (department.isError) {
    return isForbidden(department.error) ? (
      <Forbidden description="You don't have permission to see this department." />
    ) : (
      <ErrorState description={errorMessage(department.error)} onRetry={() => department.refetch()} />
    );
  }
  const { id, slug, name, viewer } = department.data;
  return (
    <RankLoader
      departmentId={id}
      canManage={viewer.canManageRanks}
      ladder={{ path: `/departments/${slug}?tab=ranks`, name, viewAs: (rank) => `${rank}, ${name}` }}
    />
  );
}

/** A staff rank, or a new one. */
export function StaffRankPage() {
  const { viewer } = useCommunityContext();
  return (
    <RankLoader
      canManage={viewer.canManageRanks}
      ladder={{ path: "/ranks", name: "Staff ranks", viewAs: (rank) => rank }}
    />
  );
}

interface Ladder {
  path: string;
  name: string;
  /** What the banner calls a rank of it while the site is shown as that rank. */
  viewAs: (rankName: string) => string;
}

function RankLoader({
  departmentId,
  canManage,
  ladder
}: {
  departmentId?: string;
  canManage: boolean;
  ladder: Ladder;
}) {
  const { rankId = "" } = useParams();
  const isNew = rankId === "new";
  const ranks = useRanks(departmentId, { enabled: canManage });
  const rank = ranks.data?.find((entry) => entry.id === rankId && entry.departmentId === (departmentId ?? null));
  usePageTitle(isNew ? "Add rank" : rank?.name);

  if (!canManage) {
    return (
      <Forbidden requiredPermission="cms.ranks.manage" description="You don't have permission to manage these ranks." />
    );
  }
  if (ranks.isPending) return <LoadingState label="Loading rank…" />;
  if (ranks.isError) {
    return <ErrorState description={errorMessage(ranks.error)} onRetry={() => ranks.refetch()} />;
  }
  if (!rank && !isNew) {
    return <ErrorState title="This rank doesn't exist" description="Somebody may have deleted it." />;
  }
  return <RankEditor key={rankId} rank={rank} departmentId={departmentId ?? null} ladder={ladder} />;
}

function RankEditor({
  rank,
  departmentId,
  ladder
}: {
  /** Missing for a new one. */
  rank?: ListedRank;
  departmentId: string | null;
  ladder: Ladder;
}) {
  const { toast } = useToast();
  const { preview } = useCommunityContext();
  const viewAs = useViewAs();
  const navigate = useNavigate();
  const create = useCreateRank();
  const update = useUpdateRank(rank?.id ?? "");
  const remove = useDeleteRank();
  const mutation = rank ? update : create;
  const grantable = useGrantablePermissions(departmentId ?? undefined).data ?? [];

  const saved = {
    name: rank?.name ?? "",
    iconUrl: rank?.iconUrl ?? null,
    isAdmin: rank?.isAdmin ?? false,
    permissions: inCatalogOrder(rank?.permissions ?? []),
    weeklyHours: hoursOf(rank?.weeklyMinutes)
  };
  const { draft, edit, discard, dirty } = useDraft(saved);
  useUnsavedChanges(dirty);
  const [nameError, setNameError] = useState<string>();
  const [hoursError, setHoursError] = useState<string>();

  const scope: RankScope = departmentId ? "department" : "community";
  const readOnly = rank !== undefined && !rank.canManage;
  const nameFixed = readOnly || Boolean(rank?.systemKey);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const { weeklyHours, ...next } = { ...draft, name: draft.name.trim() };
    if (next.name.length < 2) {
      setNameError("Enter a name of at least 2 characters.");
      document.getElementById("rank-name")?.focus();
      return;
    }
    const weeklyMinutes = parseHours(weeklyHours);
    if (weeklyMinutes === undefined) {
      setHoursError("Enter hours like 4 or 2.5, up to 168.");
      document.getElementById("rank-hours")?.focus();
      return;
    }
    edit({ ...next, weeklyHours: hoursOf(weeklyMinutes) });
    if (rank) {
      update.mutate({ ...next, weeklyMinutes }, { onSuccess: () => toast({ title: "Rank saved", variant: "success" }) });
      return;
    }
    create.mutate(
      { ...next, weeklyMinutes, departmentId },
      {
        onSuccess: ({ name }) => {
          toast({
            title: `Added ${name}`,
            description: "It starts as the lowest rank. You can move it up in the list.",
            variant: "success"
          });
          navigate(ladder.path, alreadySaved);
        }
      }
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={<BackLink to={ladder.path}>{ladder.name}</BackLink>}
        icon={rank?.iconUrl ? <RankInsignia src={rank.iconUrl} className="size-10" /> : undefined}
        title={rank?.name ?? "Add rank"}
        actions={
          rank && preview.canUse && rank.systemKey !== "owner" && !dirty ? (
            <Button
              variant="outline"
              onClick={() => {
                viewAs.setView(rank.id, ladder.viewAs(rank.name));
                navigate("/");
              }}
            >
              See the site as {rank.name}
            </Button>
          ) : null
        }
      />

      {readOnly ? <Notice>{lockedReason(rank)}</Notice> : null}

      <form onSubmit={submit} noValidate>
        <Stack gap="lg">
          {mutation.isError ? (
            <Alert variant="destructive">
              <AlertTitle>{rank ? "Couldn't save the rank" : "Couldn't add the rank"}</AlertTitle>
              <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
            </Alert>
          ) : null}

          <Card className="grid gap-5 p-5 sm:grid-cols-2">
            <Field id="rank-name" required={!nameFixed} error={nameError}>
              <FieldLabel>Name</FieldLabel>
              <FieldControl>
                <Input
                  value={draft.name}
                  onChange={(event) => {
                    edit({ name: event.target.value });
                    setNameError(undefined);
                  }}
                  placeholder="Sergeant"
                  maxLength={120}
                  autoFocus={!rank}
                  disabled={nameFixed}
                />
              </FieldControl>
              {rank?.systemKey === "everyone" ? (
                <FieldDescription>Every member has this rank, so its name is fixed.</FieldDescription>
              ) : null}
            </Field>
            <Field>
              <FieldLabel>Insignia</FieldLabel>
              <CommunityImagePicker
                api={api}
                scope="rank_icon"
                value={draft.iconUrl}
                onChange={(iconUrl) => edit({ iconUrl })}
                disabled={readOnly}
              />
            </Field>
            {rank?.systemKey ? null : (
              <Field id="rank-hours" error={hoursError}>
                <FieldLabel>Hours a week</FieldLabel>
                <FieldControl>
                  <Input
                    value={draft.weeklyHours}
                    onChange={(event) => {
                      edit({ weeklyHours: event.target.value });
                      setHoursError(undefined);
                    }}
                    placeholder="4"
                    inputMode="decimal"
                    maxLength={6}
                    className="w-28"
                    disabled={readOnly}
                  />
                </FieldControl>
                <FieldDescription>
                  {departmentId
                    ? "Time on duty in this department that everyone with this rank should reach."
                    : "Time on duty in any department that everyone with this rank should reach."}{" "}
                  Leave it empty for none.
                </FieldDescription>
              </Field>
            )}
          </Card>

          <Card>
            <div className="px-5 pt-5">
              <CardTitle>Permissions</CardTitle>
            </div>
            <RankPermissionEditor
              scope={scope}
              departmentId={departmentId}
              rankId={rank?.id}
              value={draft}
              saved={saved}
              grantable={grantable}
              readOnly={readOnly}
              canBeAdmin={!rank?.systemKey}
              onChange={edit}
            />
          </Card>

          {rank ? (
            <SaveBar
              dirty={dirty}
              saving={update.isPending}
              onDiscard={() => {
                discard();
                setNameError(undefined);
                setHoursError(undefined);
                update.reset();
              }}
            />
          ) : (
            <Button type="submit" className="self-start" loading={create.isPending}>
              Add rank
            </Button>
          )}
        </Stack>
      </form>

      {rank && !readOnly && !rank.systemKey ? (
        <DeleteSection
          name={rank.name}
          noun="rank"
          consequence={deleteRankConsequence}
          onDelete={async () => {
            await remove.mutateAsync(rank.id);
            toast({ title: `Deleted ${rank.name}`, variant: "success" });
            navigate(ladder.path, alreadySaved);
          }}
        />
      ) : null}
    </Stack>
  );
}

const hoursOf = (minutes: number | null | undefined) => (minutes ? String(Number((minutes / 60).toFixed(2))) : "");

/** Hours as whole minutes, null for none, or undefined when it isn't a sensible number. */
function parseHours(text: string): number | null | undefined {
  const value = text.trim().replace(",", ".");
  if (!value) return null;
  const minutes = Math.round(Number(value) * 60);
  if (!/^\d*\.?\d+$/.test(value) || minutes > 7 * 24 * 60) return undefined;
  return minutes || null;
}

const lockedReason = (rank: ListedRank) =>
  rank.systemKey === "owner"
    ? "The owner can always do everything, so this rank can't be changed."
    : "You can only change ranks below your own.";

function Notice({ children }: { children: ReactNode }) {
  return (
    <Alert>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
