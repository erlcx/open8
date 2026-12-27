import { useId, useState } from "react";
import {
  Button,
  cn,
  Combobox,
  Input,
  RankInsignia,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  useToast
} from "@open8/ui";
import { canRankGrant, rankPermissionKeys, type PermissionDefinition } from "@open8/permissions";

import { useDepartments } from "../../lib/departments";
import { useRanks } from "../../lib/ranks";
import { useCommunityContext } from "../communities/community-layout";
import { inCatalogOrder, permissionGroups, type RankScope } from "./rank-permissions";

interface Access {
  isAdmin: boolean;
  permissions: string[];
}

/**
 * What a rank allows: an administrator switch, or one switch per permission, a group at a time.
 *
 * Nobody can hand out what they don't have themselves, so those switches are off limits. What the
 * rank already had stays as it is: it can be taken away, and put back before saving.
 */
export function RankPermissionEditor({
  scope,
  departmentId,
  rankId,
  value,
  saved,
  grantable,
  readOnly,
  canBeAdmin,
  onChange
}: {
  scope: RankScope;
  departmentId: string | null;
  /** The rank being edited, so it isn't offered to copy from. */
  rankId?: string;
  value: Access;
  saved: Access;
  /** What the viewer has themselves. */
  grantable: string[];
  readOnly: boolean;
  canBeAdmin: boolean;
  onChange: (change: Partial<Access>) => void;
}) {
  const { toast } = useToast();
  const groups = permissionGroups(scope);
  const [groupName, setGroupName] = useState<string>(groups[0].name);
  const [search, setSearch] = useState("");

  const held = new Set(value.permissions);
  const allowed = (key: string) =>
    !readOnly && (grantable.includes(key) || saved.isAdmin || saved.permissions.includes(key));
  const canGiveAdmin = saved.isAdmin || rankPermissionKeys(scope).every((key) => grantable.includes(key));

  const set = (keys: string[], on: boolean) =>
    onChange({
      permissions: inCatalogOrder(on ? [...held, ...keys] : [...held].filter((key) => !keys.includes(key)))
    });

  const needle = search.trim().toLowerCase();
  const shown = needle
    ? groups
        .map((group) => ({
          ...group,
          permissions: group.permissions.filter(({ label, description }) =>
            `${label} ${description}`.toLowerCase().includes(needle)
          )
        }))
        .filter((group) => group.permissions.length > 0)
    : groups.filter((group) => group.name === groupName);
  const countOf = (group: (typeof groups)[number]) => group.permissions.filter(({ key }) => held.has(key)).length;

  function copyFrom(name: string, source: Access) {
    const wanted = (source.isAdmin ? rankPermissionKeys(scope) : source.permissions).filter((key) =>
      canRankGrant(key, scope)
    );
    const copied = wanted.filter(allowed);
    const skipped = wanted.length - copied.length;
    onChange({ isAdmin: false, permissions: inCatalogOrder(copied) });
    toast({
      title: `Copied what ${name} can do`,
      description:
        skipped > 0
          ? `Left out ${skipped} ${skipped === 1 ? "permission" : "permissions"} you don't have yourself.`
          : undefined,
      variant: skipped > 0 ? "warning" : "success"
    });
  }

  return (
    <div className="mt-2 divide-y divide-border">
      {canBeAdmin || value.isAdmin ? (
        <Row
          label="Administrator"
          description={
            scope === "community"
              ? "Can do everything in the community and in every department."
              : "Can do everything in this department."
          }
          problem={!readOnly && !canGiveAdmin ? "You can't do everything yourself, so you can't give this." : undefined}
          checked={value.isAdmin}
          disabled={readOnly || !canGiveAdmin}
          onChange={(isAdmin) => onChange({ isAdmin })}
        />
      ) : null}

      {value.isAdmin ? null : (
        <>
          <div className="flex flex-wrap items-center gap-3 px-5 py-3">
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="warrants"
              aria-label="Search permissions"
              className="w-full sm:w-60"
            />
            {readOnly ? null : (
              <CopyFrom scope={scope} departmentId={departmentId} rankId={rankId} onCopy={copyFrom} />
            )}
          </div>

          <div className="md:grid md:grid-cols-[13rem_minmax(0,1fr)]">
            {/* Searching looks through every group, so choosing one would do nothing. */}
            <div className={cn("px-5 py-3 md:hidden", needle && "hidden")}>
              <Select value={groupName} onValueChange={setGroupName}>
                <SelectTrigger aria-label="Kind of permission">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {groups.map((group) => (
                    <SelectItem key={group.name} value={group.name}>
                      {group.name} ({countOf(group)} of {group.permissions.length})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <ul className="hidden border-r border-border p-2 md:block" aria-label="Kinds of permission">
              {groups.map((group) => {
                const active = !needle && group.name === groupName;
                return (
                  <li key={group.name}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setGroupName(group.name);
                        setSearch("");
                      }}
                      className={cn(
                        "flex w-full items-center justify-between rounded px-3 py-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                        active ? "bg-accent font-semibold" : "text-muted-foreground"
                      )}
                    >
                      {group.name}
                      <span className="text-[13px] font-normal tabular-nums text-muted-foreground">
                        {countOf(group)} of {group.permissions.length}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="min-w-0 divide-y divide-border">
              {shown.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-muted-foreground">
                  No permission matches “{search.trim()}”.
                </p>
              ) : null}
              {shown.map((group) => (
                <Group
                  key={group.name}
                  name={group.name}
                  permissions={group.permissions}
                  held={held}
                  allowed={allowed}
                  readOnly={readOnly}
                  onSet={set}
                />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Group({
  name,
  permissions,
  held,
  allowed,
  readOnly,
  onSet
}: {
  name: string;
  permissions: PermissionDefinition[];
  held: Set<string>;
  allowed: (key: string) => boolean;
  readOnly: boolean;
  onSet: (keys: string[], on: boolean) => void;
}) {
  const changeable = permissions.map(({ key }) => key).filter(allowed);
  const allOn = changeable.every((key) => held.has(key));

  return (
    <div className="divide-y divide-border">
      <div className="flex h-11 items-center justify-between pl-5 pr-2">
        <p className="text-sm font-semibold">{name}</p>
        {changeable.length > 1 ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onSet(changeable, !allOn)}>
            {allOn ? "Turn all off" : "Turn all on"}
          </Button>
        ) : null}
      </div>
      {permissions.map(({ key, label, description }) => (
        <Row
          key={key}
          label={label}
          description={description}
          problem={!readOnly && !allowed(key) ? "You don't have this yourself, so you can't give it." : undefined}
          checked={held.has(key)}
          disabled={!allowed(key)}
          onChange={(on) => onSet([key], on)}
        />
      ))}
    </div>
  );
}

function Row({
  label,
  description,
  problem,
  checked,
  disabled,
  onChange
}: {
  label: string;
  description: string;
  /** Why it can't be changed. */
  problem?: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-2.5">
      <label htmlFor={id} className={cn("min-w-0 flex-1 text-sm", !disabled && "cursor-pointer")}>
        <span className="block font-medium">{label}</span>
        <span className="block text-[13px] text-muted-foreground">{description}</span>
        {problem ? <span className="block text-[13px] text-warning">{problem}</span> : null}
      </label>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

function CopyFrom({
  scope,
  departmentId,
  rankId,
  onCopy
}: {
  scope: RankScope;
  departmentId: string | null;
  rankId?: string;
  onCopy: (name: string, source: Access) => void;
}) {
  const { viewer } = useCommunityContext();
  // Every rank for those who may see them all, or else the department's own.
  const everywhere = viewer.canReadDepartments || viewer.canManageRanks;
  const ranks = useRanks(everywhere ? undefined : (departmentId ?? undefined));
  const departments = useDepartments({ enabled: viewer.canReadDepartments });

  const sources = (ranks.data ?? [])
    .filter((rank) => rank.id !== rankId && rank.systemKey !== "owner")
    // Its own ladder first, then the other departments.
    .sort((a, b) => Number(b.departmentId === departmentId) - Number(a.departmentId === departmentId));
  if (sources.length === 0) return null;
  const insignia = sources.some((rank) => rank.iconUrl);

  return (
    <Combobox
      className="w-full sm:w-60"
      aria-label="Copy from another rank"
      placeholder="Copy from another rank"
      searchPlaceholder="Search ranks"
      emptyText="No rank matches"
      options={sources.map((rank) => {
        const department = departments.data?.find(({ id }) => id === rank.departmentId);
        const where = department ? (department.shortName ?? department.name) : rank.departmentId ? null : "Staff";
        const ownLadder = rank.departmentId === departmentId && scope === "department";
        return {
          value: rank.id,
          label: ownLadder || !where ? rank.name : `${rank.name} (${where})`,
          icon: insignia ? <RankInsignia src={rank.iconUrl} className="size-5" /> : undefined
        };
      })}
      onChange={(id) => {
        const source = sources.find((rank) => rank.id === id);
        if (source) onCopy(source.name, source);
      }}
    />
  );
}
