import {
  Checkbox,
  Combobox,
  DepartmentPlate,
  Field,
  FieldDescription,
  FieldLabel,
  LoadingState,
  RankInsignia,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@open8/ui";
import type { DocumentVisibility } from "@open8/types";
import { errorMessage } from "@open8/api-client";

import type { DocumentAudienceOptions } from "../lib/api";

/** Who can read a document or an announcement. Both follow the same rule. */
export interface AudienceTarget {
  visibility: DocumentVisibility;
  departmentId: string | null;
  visibleRankIds: string[];
}

const LABELS: Record<DocumentVisibility, string> = {
  members: "All members",
  department: "One department",
  rank: "Certain ranks",
  staff: "Staff only"
};

/**
 * Names the audience: a department's plate, the ranks, or everyone. Only people who manage
 * these can load the options, so only they should be shown it.
 */
export function Audience({
  target,
  options
}: {
  target: AudienceTarget;
  options: DocumentAudienceOptions | undefined;
}) {
  if (target.visibility === "department") {
    const department = options?.departments.find((item) => item.id === target.departmentId);
    if (department) return <DepartmentPlate department={department} />;
  }
  if (target.visibility === "rank") {
    const names = (options?.ranks ?? [])
      .filter((rank) => target.visibleRankIds.includes(rank.id))
      .map((rank) => rank.name);
    if (names.length > 2) return <span title={names.join(", ")}>{names.length} ranks</span>;
    if (names.length > 0) return <span>{names.join(" and ")}</span>;
  }
  return <span>{LABELS[target.visibility]}</span>;
}

/** What the settings form holds while someone picks an audience. */
interface AudienceDraft {
  visibility: DocumentVisibility;
  /** Empty until one is chosen. */
  departmentId: string;
  visibleRankIds: string[];
}

/** Why the audience can't be saved yet. */
export function audienceProblem({ visibility, departmentId, visibleRankIds }: AudienceDraft) {
  if (visibility === "department" && !departmentId) return "Choose the department that can read it";
  if (visibility === "rank" && visibleRankIds.length === 0) return "Choose at least one rank that can read it";
  return null;
}

/** The draft without what the chosen audience doesn't use. */
export function audienceOnly<T extends AudienceDraft>(draft: T): T {
  return {
    ...draft,
    departmentId: draft.visibility === "department" ? draft.departmentId : "",
    visibleRankIds: draft.visibility === "rank" ? draft.visibleRankIds : []
  };
}

export function AudienceFields({
  draft: { visibility, departmentId, visibleRankIds },
  edit,
  options,
  error,
  noun
}: {
  draft: AudienceDraft;
  edit: (change: Partial<AudienceDraft>) => void;
  options: DocumentAudienceOptions | undefined;
  /** Why the options couldn't be loaded. */
  error: Error | null;
  /** What they'd read, e.g. "documents". */
  noun: string;
}) {
  return (
    <>
      <Field>
        <FieldLabel>Who can read it</FieldLabel>
        <Select
          value={visibility}
          onValueChange={(value) => edit({ visibility: value as DocumentVisibility })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {visibility === "staff" ? (
          <FieldDescription>Staff here means people who can manage {noun}.</FieldDescription>
        ) : null}
      </Field>

      {error ? (
        <p className="text-sm text-destructive">
          Couldn't load the departments and ranks. {errorMessage(error)}
        </p>
      ) : visibility === "department" ? (
        <Field required>
          <FieldLabel>Department</FieldLabel>
          <Combobox
            options={(options?.departments ?? []).map((department) => ({
              value: department.id,
              label: department.name,
              icon: <DepartmentPlate department={department} />
            }))}
            value={departmentId}
            onChange={(value) => edit({ departmentId: value })}
            placeholder={options ? "Choose a department" : "Loading departments…"}
            searchPlaceholder="Search departments"
            emptyText="No departments"
            disabled={!options}
            aria-label="Department"
          />
        </Field>
      ) : visibility === "rank" ? (
        <RankChecklist
          ranks={options?.ranks}
          selected={visibleRankIds}
          onChange={(ids) => edit({ visibleRankIds: ids })}
        />
      ) : null}
    </>
  );
}

function RankChecklist({
  ranks,
  selected,
  onChange
}: {
  ranks: DocumentAudienceOptions["ranks"] | undefined;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  if (!ranks) return <LoadingState label="Loading ranks…" />;
  if (ranks.length === 0) {
    return <p className="text-sm text-muted-foreground">There are no ranks yet. Pick someone else.</p>;
  }

  const groups = new Map<string, typeof ranks>();
  for (const rank of ranks) {
    const group = rank.departmentName ?? "Community";
    groups.set(group, [...(groups.get(group) ?? []), rank]);
  }

  return (
    <div className="flex flex-col gap-4">
      {[...groups].map(([name, members]) => (
        <fieldset key={name}>
          <legend className="text-label pb-1">{name}</legend>
          {members.map((rank) => (
            <label
              key={rank.id}
              className="-mx-2 flex cursor-pointer items-center gap-3 rounded px-2 py-1.5 text-sm hover:bg-accent/40"
            >
              <Checkbox
                checked={selected.includes(rank.id)}
                onCheckedChange={(checked) =>
                  onChange(
                    checked === true ? [...selected, rank.id] : selected.filter((id) => id !== rank.id)
                  )
                }
              />
              {rank.iconUrl ? <RankInsignia src={rank.iconUrl} /> : null}
              {rank.name}
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}
