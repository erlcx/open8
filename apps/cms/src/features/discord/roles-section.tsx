import { useState } from "react";
import { Trash2 } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  Combobox,
  DepartmentPlate,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  LoadingState,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { DiscordConnection, DiscordRoleMapping } from "../../lib/api";
import { useDepartments } from "../../lib/departments";
import {
  useDeleteDiscordMapping,
  useDiscordMappings
} from "../../lib/discord";
import { AddToRoleDialog, NewMappingDialog } from "./role-dialogs";
import { COMMUNITY_SCOPE, departmentOption } from "./department-options";

/** Existing mappings grouped by server + role: "who gets @Role". */
interface RoleGroup {
  key: string;
  connectionId: string;
  guildName: string | null;
  discordRoleId: string;
  discordRoleName: string | null;
  items: DiscordRoleMapping[];
}

export function RolesSection({
  connections,
  onReview
}: {
  connections: DiscordConnection[];
  onReview: () => void;
}) {
  const { toast } = useToast();
  const mappings = useDiscordMappings();
  const departments = useDepartments();
  const remove = useDeleteDiscordMapping();

  const [serverFilter, setServerFilter] = useState("");
  const [scopeFilter, setScopeFilter] = useState("");
  const [search, setSearch] = useState("");

  const departmentOf = (mapping: DiscordRoleMapping) => {
    const id = mapping.subjectType === "department" ? mapping.subjectId : mapping.subjectDepartmentId;
    return departments.data?.find((department) => department.id === id);
  };

  function matchesScope(mapping: DiscordRoleMapping) {
    if (!scopeFilter) return true;
    if (scopeFilter === COMMUNITY_SCOPE) {
      return mapping.subjectType === "rank" && mapping.subjectDepartmentId === null;
    }
    return (
      (mapping.subjectType === "department" && mapping.subjectId === scopeFilter) ||
      (mapping.subjectType === "rank" && mapping.subjectDepartmentId === scopeFilter)
    );
  }

  const all = mappings.data ?? [];
  const query = search.trim().toLowerCase();
  const filtered = all.filter((mapping) => {
    if (serverFilter && mapping.connectionId !== serverFilter) return false;
    if (!matchesScope(mapping)) return false;
    if (
      query &&
      !mapping.subjectName.toLowerCase().includes(query) &&
      !(mapping.discordRoleName ?? "").toLowerCase().includes(query)
    ) {
      return false;
    }
    return true;
  });
  const hasFilters = Boolean(serverFilter || scopeFilter || query);

  // Group the (filtered) mappings into "who gets @Role in <server>" sections.
  const groups: RoleGroup[] = [];
  const groupByKey = new Map<string, RoleGroup>();
  for (const mapping of filtered) {
    const key = `${mapping.connectionId}:${mapping.discordRoleId}`;
    let group = groupByKey.get(key);
    if (!group) {
      group = {
        key,
        connectionId: mapping.connectionId,
        guildName: mapping.guildName,
        discordRoleId: mapping.discordRoleId,
        discordRoleName: mapping.discordRoleName,
        items: []
      };
      groupByKey.set(key, group);
      groups.push(group);
    }
    group.items.push(mapping);
  }

  const severalServers = connections.length > 1;
  const serverFilterOptions = [
    { value: "", label: "All servers" },
    ...connections.map((c) => ({ value: c.id, label: c.guildName ?? "Discord server" }))
  ];
  const scopeFilterOptions = [
    { value: "", label: "All departments" },
    { value: COMMUNITY_SCOPE, label: "Community ranks" },
    ...(departments.data ?? []).map(departmentOption)
  ];

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold leading-6">Roles</h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            People have a role for as long as they have one of its ranks or are in one of its departments.
          </p>
        </div>
        <NewMappingDialog connections={connections} onSaved={onReview} />
      </div>

      {all.some((mapping) => !mapping.applied) ? (
        <Alert variant="warning" className="mb-3">
          <AlertTitle>Some of these roles haven't been given out yet</AlertTitle>
          <AlertDescription>
            <p>Check who gets or loses a role, then sync.</p>
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onReview}>
              Review and sync
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {all.length > 5 || hasFilters ? (
        <div className="mb-3 grid gap-3 sm:flex sm:flex-wrap">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Trooper"
            aria-label="Search roles and ranks"
            className="sm:w-64"
          />
          {severalServers ? (
            <Combobox
              className="sm:w-48"
              options={serverFilterOptions}
              value={serverFilter}
              onChange={setServerFilter}
              placeholder="All servers"
              searchPlaceholder="Search servers"
              aria-label="Filter by server"
            />
          ) : null}
          <Combobox
            className="sm:w-56"
            options={scopeFilterOptions}
            value={scopeFilter}
            onChange={setScopeFilter}
            placeholder="All departments"
            searchPlaceholder="Search departments"
            aria-label="Filter by department"
          />
        </div>
      ) : null}

      {mappings.isPending ? (
        <LoadingState label="Loading roles…" />
      ) : mappings.isError ? (
        <ErrorState description={errorMessage(mappings.error)} onRetry={() => mappings.refetch()} />
      ) : groups.length === 0 ? (
        <EmptyState title={all.length === 0 ? "No roles yet" : "No roles match"} />
      ) : (
        <Card className="divide-y divide-border">
          {groups.map((group) => (
            <div key={group.key} className="grid gap-x-6 gap-y-2 px-5 py-4 md:grid-cols-[14rem_1fr]">
              <div className="min-w-0">
                <h3 className="break-words text-sm font-semibold">
                  @{group.discordRoleName ?? "Deleted role"}
                </h3>
                {severalServers ? (
                  <p className="break-words text-sm text-muted-foreground">
                    {group.guildName ?? "Discord server"}
                  </p>
                ) : null}
              </div>
              <div className="min-w-0">
                <ul>
                  {group.items.map((mapping) => {
                    const department = departmentOf(mapping);
                    return (
                      <li key={mapping.id} className="flex min-h-9 items-center justify-between gap-2">
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                          {department ? <DepartmentPlate department={department} /> : null}
                          {mapping.subjectType === "department"
                            ? `Everyone in ${mapping.subjectName}`
                            : mapping.subjectName}
                          {mapping.applied ? null : (
                            <span className="text-muted-foreground">(not given out yet)</span>
                          )}
                        </span>
                        <IconButton
                          label={`Stop giving this role to ${mapping.subjectName}`}
                          variant="ghost"
                          size="sm"
                          /* Only the row being removed: one shared `isPending` would grey out
                             every button on the page. */
                          loading={remove.isPending && remove.variables === mapping.id}
                          onClick={() =>
                            remove.mutate(mapping.id, {
                              onSuccess: () =>
                                toast({
                                  title: `${mapping.subjectName} removed from the role`,
                                  description: "People keep it until the next sync."
                                }),
                              onError: (err) => toast({ title: errorMessage(err), variant: "destructive" })
                            })
                          }
                        >
                          <Trash2 aria-hidden />
                        </IconButton>
                      </li>
                    );
                  })}
                </ul>
                <AddToRoleDialog
                  connectionId={group.connectionId}
                  discordRoleId={group.discordRoleId}
                  roleName={group.discordRoleName ?? "Deleted role"}
                  onSaved={onReview}
                />
              </div>
            </div>
          ))}
        </Card>
      )}
    </section>
  );
}
