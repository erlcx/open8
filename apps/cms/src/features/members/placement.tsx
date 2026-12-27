import { useState } from "react";
import {
  DepartmentPlate,
  Field,
  FieldDescription,
  FieldLabel,
  RankInsignia,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { Rank } from "../../lib/api";
import { useDepartments } from "../../lib/departments";
import { useRanks } from "../../lib/ranks";

const NONE = "__none__";

/**
 * Radix also reports an empty choice, when the options change under a select inside a form.
 * Nobody made it.
 */
const picked = (set: (value: string | null) => void) => (value: string) => {
  if (value) set(value === NONE ? null : value);
};

/**
 * A department and a rank in it. The rank starts at the lowest one the viewer may give, which is
 * where new people go, and only offers the ranks they may give.
 */
export function usePlacement(
  initial: { departmentId?: string | null; /** The rank to start from, or null for none. */ rankId?: string | null } = {}
) {
  const [departmentId, setDepartmentId] = useState(initial.departmentId ?? null);
  /** Undefined until somebody picks. */
  const [chosenRankId, setRankId] = useState(initial.rankId);
  const query = useRanks(departmentId ?? undefined, { enabled: departmentId !== null });
  const ranks = departmentId
    ? (query.data ?? []).filter((rank) => rank.canGive || rank.id === initial.rankId)
    : [];

  return {
    departmentId,
    setDepartmentId: (next: string | null) => {
      setDepartmentId(next);
      setRankId(undefined);
    },
    ranks,
    rankId: chosenRankId === undefined ? (ranks.at(-1)?.id ?? null) : chosenRankId,
    setRankId,
    /** False while the ranks load: whoever submitted then would get no rank by accident. */
    ready: departmentId === null || query.isSuccess,
    error: departmentId ? query.error : null
  };
}

export type Placement = ReturnType<typeof usePlacement>;

export function DepartmentField({
  placement,
  none
}: {
  placement: Placement;
  /** What choosing no department is called. Leave out to require one. */
  none?: string;
}) {
  const departments = useDepartments();
  return (
    <Field required={!none} error={departments.isError ? errorMessage(departments.error) : undefined}>
      <FieldLabel>Department</FieldLabel>
      <Select
        value={placement.departmentId ?? (none ? NONE : "")}
        onValueChange={picked(placement.setDepartmentId)}
        disabled={!departments.isSuccess}
      >
        <SelectTrigger>
          <SelectValue placeholder="Choose a department" />
        </SelectTrigger>
        <SelectContent>
          {none ? <SelectItem value={NONE}>{none}</SelectItem> : null}
          {(departments.data ?? []).map((department) => (
            <SelectItem key={department.id} value={department.id}>
              <span className="flex min-w-0 items-center gap-2">
                <DepartmentPlate department={department} />
                <span className="truncate">{department.name}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function RankField({ placement, label = "Rank" }: { placement: Placement; label?: string }) {
  const { departmentId, ranks, rankId, setRankId, ready, error } = placement;
  if (!departmentId) return null;
  return (
    <Field error={error ? `Couldn't load the ranks. ${errorMessage(error)}` : undefined}>
      <FieldLabel>{label}</FieldLabel>
      <Select
        value={ready ? (rankId ?? NONE) : ""}
        onValueChange={picked(setRankId)}
        disabled={!ready}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <RankOptions ranks={ranks} />
        </SelectContent>
      </Select>
      {ready && ranks.length === 0 ? (
        <FieldDescription>There's no rank here you can give.</FieldDescription>
      ) : null}
    </Field>
  );
}

function RankOptions({ ranks }: { ranks: Rank[] }) {
  const insignia = ranks.some((rank) => rank.iconUrl);
  return (
    <>
      {ranks.map((rank) => (
        <SelectItem key={rank.id} value={rank.id}>
          <span className="flex min-w-0 items-center gap-2">
            {insignia ? <RankInsignia src={rank.iconUrl} /> : null}
            <span className="truncate">{rank.name}</span>
          </span>
        </SelectItem>
      ))}
      <SelectItem value={NONE}>No rank</SelectItem>
    </>
  );
}
