import { useState } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Checkbox,
  Combobox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldLabel,
  Input,
  RankInsignia,
  Stack
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { DiscordConnection, DiscordMappingDirection, DiscordMappingTarget } from "../../lib/api";
import { useDepartments } from "../../lib/departments";
import {
  useCreateDiscordMappings,
  useDiscordConnectionRoles
} from "../../lib/discord";
import { useRanks } from "../../lib/ranks";
import { COMMUNITY_SCOPE, departmentOption } from "./department-options";

/** A small swatch of a Discord role's color (a bare ring when the role has no color). */
function roleSwatch(color: number) {
  const hex = color ? `#${color.toString(16).padStart(6, "0")}` : null;
  return (
    <span
      aria-hidden
      className="size-3.5 shrink-0 rounded-full border border-border"
      style={hex ? { backgroundColor: hex } : undefined}
    />
  );
}

/** An editable "who gets the role" row. `item` is "" until picked. */
interface TargetRow {
  id: string;
  scope: string;
  item: string;
  direction: DiscordMappingDirection;
}

function newTargetRow(): TargetRow {
  return { id: crypto.randomUUID(), scope: COMMUNITY_SCOPE, item: "", direction: "exact" };
}

/** Resolve the fully-specified rows into API targets (incomplete rows are ignored). */
function resolveTargets(rows: TargetRow[]): DiscordMappingTarget[] {
  return rows.flatMap((row) => {
    if (!row.item) return [];
    const [kind, id] = row.item.split(":");
    const subjectType = (kind === "dept" ? "department" : "rank") as DiscordMappingTarget["subjectType"];
    return [{ subjectType, subjectId: id, direction: subjectType === "rank" ? row.direction : "exact" }];
  });
}

const directionOptions = [
  { value: "exact", label: "Only this rank" },
  { value: "above", label: "This rank and above" },
  { value: "below", label: "This rank and below" }
];

/**
 * An editable list of "who gets the role" rows (a rank — optionally & above/below
 * — or a whole department). Every field stays editable until the parent submits.
 * Shared by the new-mapping dialog and the per-role "add who" dialog.
 */
function TargetBuilder({
  rows,
  onChange
}: {
  rows: TargetRow[];
  onChange: (next: TargetRow[]) => void;
}) {
  const departments = useDepartments();
  const ranks = useRanks();

  const scopeOptions = [
    { value: COMMUNITY_SCOPE, label: "Community ranks" },
    ...(departments.data ?? []).map(departmentOption)
  ];

  function itemOptionsFor(scope: string) {
    const inScope = (ranks.data ?? []).filter(
      (rank) => rank.departmentId === (scope === COMMUNITY_SCOPE ? null : scope)
    );
    const insignia = inScope.some((rank) => rank.iconUrl);
    const rankOptions = inScope.map((rank) => ({
      value: `rank:${rank.id}`,
      label: rank.name,
      icon: insignia ? <RankInsignia src={rank.iconUrl} /> : undefined
    }));
    return scope === COMMUNITY_SCOPE
      ? rankOptions
      : [{ value: `dept:${scope}`, label: "Everyone in the department" }, ...rankOptions];
  }

  function update(id: string, patch: Partial<TargetRow>) {
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  return (
    <div className="space-y-3">
      {rows.map((row) => {
        const isRank = row.item.startsWith("rank:");
        return (
          <div key={row.id} className="space-y-2 border-b border-border pb-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Combobox
                options={scopeOptions}
                value={row.scope}
                onChange={(value) => update(row.id, { scope: value, item: "" })}
                placeholder="Community ranks"
                searchPlaceholder="Search departments"
                aria-label="Department"
              />
              <Combobox
                options={itemOptionsFor(row.scope)}
                value={row.item}
                onChange={(value) => update(row.id, { item: value })}
                placeholder="Choose a rank"
                searchPlaceholder="Search ranks"
                emptyText="No ranks"
                aria-label="Rank"
              />
            </div>
            <div className={isRank || rows.length > 1 ? "flex items-center justify-between gap-2" : "hidden"}>
              {isRank ? (
                <Combobox
                  className="w-48"
                  options={directionOptions}
                  value={row.direction}
                  onChange={(value) => update(row.id, { direction: value as DiscordMappingDirection })}
                  placeholder="Only this rank"
                  searchPlaceholder="Search"
                  aria-label="Rank range"
                />
              ) : (
                <span />
              )}
              {rows.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onChange(rows.filter((r) => r.id !== row.id))}
                >
                  Remove
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, newTargetRow()])}>
        Add another
      </Button>
    </div>
  );
}

/** Add more ranks/departments to an existing role group ("who gets @Role"). */
export function AddToRoleDialog({
  connectionId,
  discordRoleId,
  roleName,
  onSaved
}: {
  connectionId: string;
  discordRoleId: string;
  roleName: string;
  onSaved: () => void;
}) {
  const create = useCreateDiscordMappings();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<TargetRow[]>([newTargetRow()]);

  const targets = resolveTargets(rows);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setRows([newTargetRow()]);
      create.reset();
    }
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (targets.length === 0) return;
    create.mutate(
      { connectionId, targets, discordRoleIds: [discordRoleId] },
      {
        onSuccess: () => {
          handleOpenChange(false);
          onSaved();
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          Add ranks
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>Add ranks to @{roleName}</DialogTitle>
              <DialogDescription>You see who gets the role before anything changes.</DialogDescription>
            </DialogHeader>
            {create.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't add them</AlertTitle>
                <AlertDescription>{errorMessage(create.error)}</AlertDescription>
              </Alert>
            ) : null}
            <TargetBuilder rows={rows} onChange={setRows} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={create.isPending}>
                Cancel
              </Button>
              <Button type="submit" loading={create.isPending} disabled={targets.length === 0}>
                Add ranks
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewMappingDialog({
  connections,
  onSaved
}: {
  connections: DiscordConnection[];
  onSaved: () => void;
}) {
  const create = useCreateDiscordMappings();

  const [open, setOpen] = useState(false);
  const [connectionId, setConnectionId] = useState(connections[0]?.id ?? "");
  const [rows, setRows] = useState<TargetRow[]>([newTargetRow()]);
  const [roleSearch, setRoleSearch] = useState("");
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);

  const roles = useDiscordConnectionRoles(connectionId || null, { enabled: open });

  const serverOptions = connections
    .filter((c) => c.status !== "disconnected")
    .map((c) => ({
      value: c.id,
      label: c.guildName ?? "Discord server"
    }));

  const filteredRoles = (roles.data ?? []).filter((role) =>
    role.name.toLowerCase().includes(roleSearch.trim().toLowerCase())
  );

  const targets = resolveTargets(rows);
  const count = targets.length * selectedRoleIds.length;

  function reset() {
    setConnectionId(connections[0]?.id ?? "");
    setRows([newTargetRow()]);
    setRoleSearch("");
    setSelectedRoleIds([]);
    create.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function toggleRole(roleId: string) {
    setSelectedRoleIds((prev) =>
      prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId]
    );
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!connectionId || targets.length === 0 || selectedRoleIds.length === 0) return;
    create.mutate(
      { connectionId, targets, discordRoleIds: selectedRoleIds },
      {
        onSuccess: () => {
          handleOpenChange(false);
          onSaved();
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          Add roles
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>Add roles</DialogTitle>
              <DialogDescription>You see who gets them before anything changes.</DialogDescription>
            </DialogHeader>

            {create.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't add the roles</AlertTitle>
                <AlertDescription>{errorMessage(create.error)}</AlertDescription>
              </Alert>
            ) : null}

            {serverOptions.length > 1 ? (
              <Field>
                <FieldLabel>Server</FieldLabel>
                <Combobox
                  options={serverOptions}
                  value={connectionId}
                  onChange={(value) => {
                    setConnectionId(value);
                    setSelectedRoleIds([]);
                  }}
                  placeholder="Liberty County Roleplay"
                  searchPlaceholder="Search servers"
                  emptyText="No servers"
                  aria-label="Server"
                />
              </Field>
            ) : null}

            <Field>
              <FieldLabel>Who gets them</FieldLabel>
              <TargetBuilder rows={rows} onChange={setRows} />
            </Field>

            <Field>
              <FieldLabel>Discord roles</FieldLabel>
              <Input
                value={roleSearch}
                onChange={(event) => setRoleSearch(event.target.value)}
                placeholder="State Trooper"
                aria-label="Search roles"
              />
              <div className="max-h-44 overflow-y-auto rounded border border-border">
                {roles.isPending ? (
                  <p className="p-3 text-sm text-muted-foreground">Loading roles…</p>
                ) : roles.isError ? (
                  <p className="p-3 text-sm text-destructive">Couldn't load roles.</p>
                ) : filteredRoles.length === 0 ? (
                  <p className="p-3 text-sm text-muted-foreground">No roles by that name.</p>
                ) : (
                  filteredRoles.map((role) => (
                    <label
                      key={role.id}
                      className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-muted/50"
                    >
                      <Checkbox
                        checked={selectedRoleIds.includes(role.id)}
                        onCheckedChange={() => toggleRole(role.id)}
                      />
                      {roleSwatch(role.color)}
                      <span className="truncate text-sm">{role.name}</span>
                    </label>
                  ))
                )}
              </div>
              {selectedRoleIds.length > 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  {selectedRoleIds.length} role{selectedRoleIds.length === 1 ? "" : "s"} selected
                </p>
              ) : null}
            </Field>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={create.isPending}>
                Cancel
              </Button>
              <Button type="submit" loading={create.isPending} disabled={count === 0}>
                Add roles
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
