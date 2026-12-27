import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Hash, MessageSquare, Plus, RefreshCw, Trash2, Users } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  Checkbox,
  Combobox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  EmptyState,
  ErrorState,
  Field,
  FieldLabel,
  Forbidden,
  IconButton,
  Input,
  LoadingState,
  PageHeader,
  Stack,
  Switch,
  useToast
} from "@openten8/ui";

import {
  api,
  type DiscordConnection,
  type DiscordConnectionSettingsPatch,
  type DiscordMappingDirection,
  type DiscordMappingTarget,
  type DiscordRoleMapping
} from "../../lib/api";
import { errorMessage } from "@openten8/api-client";
import { useDepartments } from "../../lib/departments";
import { useRanks } from "../../lib/ranks";
import {
  useCreateDiscordMappings,
  useDeleteDiscordMapping,
  useDisconnectDiscordConnection,
  useDiscord,
  useDiscordConnectionChannels,
  useDiscordConnectionRoles,
  useDiscordEvents,
  useDiscordMappings,
  useResyncDiscord,
  useUpdateDiscordConnectionSettings
} from "../../lib/discord";
import { formatDateTime } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { useCommunityContext } from "../communities/community-layout";

const installErrorMessages: Record<string, string> = {
  invalid_state: "That install link expired. Try connecting again.",
  bot_not_in_guild: "The bot wasn't added to the server. Make sure you complete the Discord prompt.",
  no_guild: "No server was selected during the Discord prompt.",
  install_failed: "Connecting the server failed. Try again in a moment.",
  access_denied: "The Discord authorization was cancelled."
};

export function DiscordPage() {
  const { community, viewer } = useCommunityContext();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const discord = useDiscord({ enabled: viewer.canManageDiscord });

  useEffect(() => {
    const installError = searchParams.get("discordError");
    if (installError) {
      toast({
        title: "Discord",
        description: installErrorMessages[installError] ?? "Something went wrong with Discord.",
        variant: "destructive"
      });
      searchParams.delete("discordError");
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, toast]);

  if (!viewer.canManageDiscord) {
    return (
      <Stack gap="lg">
        <PageHeader eyebrow={community.name} title="Discord" description="Connect Discord servers and sync roles." />
        <Forbidden
          requiredPermission="cms.discord.manage"
          description="You don't have permission to manage this community's Discord integration."
        />
      </Stack>
    );
  }

  const connections = discord.data?.connections ?? [];
  const hasConnection = connections.length > 0;

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Discord"
        description="Link one or more Discord servers, then map ranks and departments to roles. The CMS stays the source of truth."
        actions={
          hasConnection ? <ResyncAllButton /> : undefined
        }
      />

      {discord.isPending ? (
        <LoadingState label="Loading Discord status…" />
      ) : discord.isError ? (
        <ErrorState description={errorMessage(discord.error)} onRetry={() => discord.refetch()} />
      ) : !discord.data.appConfigured ? (
        <Alert variant="warning">
          <AlertTitle>Discord isn't set up on this platform yet</AlertTitle>
          <AlertDescription>
            The OpenTen8 Discord application hasn't been configured by the platform operator
            (DISCORD_CLIENT_ID). Once it is, you'll be able to add the bot to your servers here.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <ServersSection connections={connections} />
          {hasConnection ? (
            <MappingsSection connections={connections} />
          ) : null}
          <ActivityCard />
        </>
      )}
    </Stack>
  );
}

function ResyncAllButton() {
  const { toast } = useToast();
  const resync = useResyncDiscord();
  return (
    <Button
      variant="outline"
      disabled={resync.isPending}
      onClick={() =>
        resync.mutate(undefined, {
          onSuccess: () => toast({ title: "Resync started", variant: "success" }),
          onError: (err) => toast({ title: errorMessage(err), variant: "destructive" })
        })
      }
    >
      <RefreshCw aria-hidden className="size-4" />
      Resync all
    </Button>
  );
}

function AddServerButton({ variant }: { variant?: "outline" }) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  async function connect() {
    setLoading(true);
    try {
      const url = await api.getDiscordInstallUrl();
      window.location.href = url;
    } catch (err) {
      toast({ title: errorMessage(err), variant: "destructive" });
      setLoading(false);
    }
  }

  return (
    <Button variant={variant} onClick={connect} disabled={loading}>
      <Plus aria-hidden className="size-4" />
      {loading ? "Opening Discord…" : "Add a server"}
    </Button>
  );
}

function ServersSection({
  connections
}: {
  connections: DiscordConnection[];
}) {
  if (connections.length === 0) {
    return (
      <EmptyState
        icon={<MessageSquare aria-hidden />}
        title="No Discord servers connected"
        description="Add the OpenTen8 bot to a Discord server to start syncing roles. You'll need Manage Server permission in Discord."
        action={<AddServerButton />}
      />
    );
  }

  return (
    <Stack gap="sm">
      <div className="flex items-center justify-between">
        <h2 className="text-label">
          Connected servers
        </h2>
        <AddServerButton variant="outline" />
      </div>
      <Stack gap="sm">
        {connections.map((connection) => (
          <ServerCard key={connection.id} connection={connection} />
        ))}
      </Stack>
    </Stack>
  );
}

/** The CAD activity categories a server can log, mirroring the API's catalog. */
const CAD_LOG_OPTIONS = [
  { value: "duty", label: "Duty & unit status" },
  { value: "calls", label: "Calls" },
  { value: "bolos", label: "BOLOs" },
  { value: "records", label: "Records" }
];

function ServerCard({
  connection
}: {
  connection: DiscordConnection;
}) {
  const { toast } = useToast();
  const disconnect = useDisconnectDiscordConnection();
  const { confirm, dialog } = useConfirm();
  const updateSettings = useUpdateDiscordConnectionSettings();
  const channels = useDiscordConnectionChannels(connection.id);

  const live = connection.liveStatus;
  // If we couldn't reach Discord for a live check, fall back to the stored state
  // rather than crying wolf.
  const inGuild = live ? live.inGuild : true;
  const canManageRoles = live ? live.canManageRoles : connection.botPermissionsOk;
  const healthy = inGuild && canManageRoles;
  const nicknameSync = connection.settings.nicknameSync === true;

  const patchSettings = (settings: DiscordConnectionSettingsPatch) =>
    updateSettings.mutate(
      { connectionId: connection.id, settings },
      {
        onError: (err) =>
          toast({ title: errorMessage(err), variant: "destructive" })
      }
    );

  const channelOptions = [
    { value: "", label: "Off" },
    ...(channels.data ?? []).map((channel) => ({
      value: channel.id,
      label: channel.parentName ? `#${channel.name} — ${channel.parentName}` : `#${channel.name}`,
      icon: <Hash aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    }))
  ];
  const cadLogEvents = Array.isArray(connection.settings.cadLogEvents)
    ? connection.settings.cadLogEvents
    : [];

  // A specific, actionable reason whenever the server needs attention.
  const reason = !inGuild
    ? "The bot isn't in this server anymore. Re-add it with “Add a server”, or kick-and-readd it in Discord."
    : !canManageRoles
      ? "The bot is missing the Manage Roles permission, or its highest role sits below the roles it needs to assign. Fix that in the server's role settings, then Resync."
      : connection.lastError;

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <p className="text-base font-semibold">{connection.guildName ?? "Discord server"}</p>
            {healthy ? (
              <Badge variant="success">Connected</Badge>
            ) : (
              <Badge variant="destructive">Needs attention</Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Last synced {connection.lastSyncedAt ? formatDateTime(connection.lastSyncedAt) : "Never"}
          </p>
          {!healthy && reason ? <p className="text-sm text-destructive">{reason}</p> : null}
          <label className="flex items-center gap-2 pt-1 text-sm">
            <Switch
              checked={nicknameSync}
              disabled={updateSettings.isPending}
              onCheckedChange={(checked) => patchSettings({ nicknameSync: checked })}
              aria-label="Sync nicknames"
            />
            Sync nicknames to display names
          </label>
          <div className="flex flex-wrap gap-4 pt-2">
            <Field className="w-64">
              <FieldLabel>Announcements channel</FieldLabel>
              <Combobox
                options={channelOptions}
                value={connection.settings.announcementChannelId ?? ""}
                onChange={(value) => patchSettings({ announcementChannelId: value || null })}
                placeholder="Off"
                searchPlaceholder="Search channels"
                aria-label="Announcements channel"
              />
              <p className="text-xs text-muted-foreground">
                Published announcements are posted here, mentioning mapped roles.
              </p>
            </Field>
            <Field className="w-64">
              <FieldLabel>Activity log channel</FieldLabel>
              <Combobox
                options={channelOptions}
                value={connection.settings.logChannelId ?? ""}
                onChange={(value) => patchSettings({ logChannelId: value || null })}
                placeholder="Off"
                searchPlaceholder="Search channels"
                aria-label="Activity log channel"
              />
              <p className="text-xs text-muted-foreground">
                Member activity and new applications land here, with review buttons.
              </p>
            </Field>
            <Field className="w-64">
              <FieldLabel>CAD log channel</FieldLabel>
              <Combobox
                options={channelOptions}
                value={connection.settings.cadLogChannelId ?? ""}
                onChange={(value) =>
                  patchSettings({
                    cadLogChannelId: value || null,
                    // First enable defaults to everything; unchecking narrows it.
                    ...(value && cadLogEvents.length === 0
                      ? { cadLogEvents: CAD_LOG_OPTIONS.map((option) => option.value) }
                      : {})
                  })
                }
                placeholder="Off"
                searchPlaceholder="Search channels"
                aria-label="CAD log channel"
              />
              <p className="text-xs text-muted-foreground">
                CAD activity lands here — choose which events below.
              </p>
            </Field>
          </div>
          {connection.settings.cadLogChannelId ? (
            <div className="flex flex-wrap gap-4 pt-1">
              {CAD_LOG_OPTIONS.map((option) => (
                <label key={option.value} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={cadLogEvents.includes(option.value)}
                    disabled={updateSettings.isPending}
                    onCheckedChange={(checked) =>
                      patchSettings({
                        cadLogEvents: checked
                          ? [...cadLogEvents, option.value]
                          : cadLogEvents.filter((value) => value !== option.value)
                      })
                    }
                    aria-label={`Log ${option.label}`}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          ) : null}
        </div>
        <Button
          variant="destructive"
          size="sm"
          loading={disconnect.isPending}
          disabled={connection.status === "disconnected"}
          onClick={() =>
            confirm({
              title: `Disconnect ${connection.guildName ?? "this server"}?`,
              description:
                "Role syncing stops and every rank-to-role mapping for this server is removed. Roles already granted in Discord stay as they are.",
              confirmLabel: "Disconnect server",
              destructive: true,
              // Errors propagate: the dialog keeps itself open and reports them.
              onConfirm: async () => {
                await disconnect.mutateAsync(connection.id);
                toast({ title: "Server disconnected", variant: "success" });
              }
            })
          }
        >
          Disconnect
        </Button>
      </div>
      {dialog}
    </Card>
  );
}

/** Existing mappings grouped by server + role: "who gets @Role". */
interface RoleGroup {
  key: string;
  connectionId: string;
  guildName: string | null;
  discordRoleId: string;
  discordRoleName: string | null;
  items: DiscordRoleMapping[];
}

function MappingsSection({
  connections
}: {
  connections: DiscordConnection[];
}) {
  const { toast } = useToast();
  const mappings = useDiscordMappings();
  const departments = useDepartments();
  const remove = useDeleteDiscordMapping();

  const [serverFilter, setServerFilter] = useState("");
  const [scopeFilter, setScopeFilter] = useState("");
  const [search, setSearch] = useState("");

  const deptNameById = useMemo(
    () => new Map((departments.data ?? []).map((d) => [d.id, d.name])),
    [departments.data]
  );

  function scopeLabel(mapping: DiscordRoleMapping) {
    if (mapping.subjectType === "department") return "Department";
    if (mapping.subjectDepartmentId) {
      return deptNameById.get(mapping.subjectDepartmentId) ?? "Department rank";
    }
    return "Community rank";
  }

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

  const serverFilterOptions = [
    { value: "", label: "All servers" },
    ...connections.map((c) => ({
      value: c.id,
      label: c.guildName ?? "Discord server",
      icon: <Hash aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    }))
  ];
  const scopeFilterOptions = [
    { value: "", label: "All scopes" },
    {
      value: COMMUNITY_SCOPE,
      label: "Community",
      icon: <Users aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    },
    ...(departments.data ?? []).map((d) => ({ value: d.id, label: d.name, iconUrl: d.iconUrl }))
  ];

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
        <div>
          <p className="text-base font-semibold">Role mapping</p>
          <p className="text-sm text-muted-foreground">
            Who gets each Discord role. Members get a role while they hold a listed rank or belong
            to a listed department; suspended or removed members lose it.
          </p>
        </div>
        <NewMappingDialog connections={connections} />
      </div>

      {all.length > 0 ? (
        <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
          <Field className="w-48">
            <FieldLabel>Server</FieldLabel>
            <Combobox
              options={serverFilterOptions}
              value={serverFilter}
              onChange={setServerFilter}
              placeholder="All servers"
              searchPlaceholder="Search servers"
              aria-label="Filter by server"
            />
          </Field>
          <Field className="w-48">
            <FieldLabel>Scope</FieldLabel>
            <Combobox
              options={scopeFilterOptions}
              value={scopeFilter}
              onChange={setScopeFilter}
              placeholder="All scopes"
              searchPlaceholder="Search scopes"
              aria-label="Filter by scope"
            />
          </Field>
          <Field className="min-w-[12rem] flex-1">
            <FieldLabel>Search</FieldLabel>
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Rank or role name"
              aria-label="Search mappings"
            />
          </Field>
          {hasFilters ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setServerFilter("");
                setScopeFilter("");
                setSearch("");
              }}
            >
              Clear
            </Button>
          ) : null}
        </div>
      ) : null}

      {mappings.isPending ? (
        <div className="p-5">
          <LoadingState label="Loading mappings…" />
        </div>
      ) : mappings.isError ? (
        <div className="p-5">
          <ErrorState description={errorMessage(mappings.error)} onRetry={() => mappings.refetch()} />
        </div>
      ) : all.length === 0 ? (
        <div className="p-5">
          <p className="text-sm text-muted-foreground">
            No mappings yet. Use <span className="font-medium">New mapping</span> to give a Discord
            role to ranks or departments.
          </p>
        </div>
      ) : groups.length === 0 ? (
        <div className="p-5">
          <p className="text-sm text-muted-foreground">No mappings match your filters.</p>
        </div>
      ) : (
        <Accordion type="multiple" defaultValue={groups.map((g) => g.key)} className="px-5">
          {groups.map((group) => (
            <AccordionItem key={group.key} value={group.key}>
              <AccordionTrigger className="hover:no-underline">
                <span className="flex flex-1 flex-wrap items-center gap-2">
                  <span className="font-semibold text-foreground">
                    @{group.discordRoleName ?? group.discordRoleId}
                  </span>
                  <span className="flex items-center gap-1 text-xs font-normal text-muted-foreground">
                    <Hash aria-hidden className="size-3" />
                    {group.guildName ?? "—"}
                  </span>
                  <Badge variant="neutral">{group.items.length}</Badge>
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <div className="space-y-1.5">
                  {group.items.map((mapping) => (
                    <div
                      key={mapping.id}
                      className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-1.5"
                    >
                      <span className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                        <Badge variant={mapping.subjectType === "department" ? "outline" : "neutral"}>
                          {scopeLabel(mapping)}
                        </Badge>
                        {mapping.subjectName}
                        {mapping.subjectType === "department" ? (
                          <span className="text-xs text-muted-foreground">(all members)</span>
                        ) : null}
                      </span>
                      <IconButton
                        label="Remove from this role"
                        variant="ghost"
                        size="sm"
                        /* Scoped to the row being removed: one shared `isPending`
                           greyed out every delete button on the page at once. */
                        loading={remove.isPending && remove.variables === mapping.id}
                        onClick={() =>
                          remove.mutate(mapping.id, {
                            onError: (err) =>
                              toast({ title: errorMessage(err), variant: "destructive" })
                          })
                        }
                      >
                        <Trash2 aria-hidden />
                      </IconButton>
                    </div>
                  ))}
                  <AddToRoleDialog
                    connectionId={group.connectionId}
                    discordRoleId={group.discordRoleId}
                    roleName={group.discordRoleName ?? group.discordRoleId}
                    guildName={group.guildName}
                  />
                </div>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      )}
    </Card>
  );
}

const COMMUNITY_SCOPE = "__community__";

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
  { value: "above", label: "This rank & above" },
  { value: "below", label: "This rank & below" }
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
    {
      value: COMMUNITY_SCOPE,
      label: "Community",
      icon: <Users aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    },
    ...(departments.data ?? []).map((d) => ({ value: d.id, label: d.name, iconUrl: d.iconUrl }))
  ];

  function itemOptionsFor(scope: string) {
    const all = ranks.data ?? [];
    if (scope === COMMUNITY_SCOPE) {
      return all
        .filter((r) => r.departmentId === null)
        .map((r) => ({ value: `rank:${r.id}`, label: r.name, iconUrl: r.iconUrl }));
    }
    const dept = (departments.data ?? []).find((d) => d.id === scope);
    const deptRanks = all
      .filter((r) => r.departmentId === scope)
      .map((r) => ({ value: `rank:${r.id}`, label: r.name, iconUrl: r.iconUrl }));
    return [
      { value: `dept:${scope}`, label: "Whole department (all members)", iconUrl: dept?.iconUrl ?? null },
      ...deptRanks
    ];
  }

  function update(id: string, patch: Partial<TargetRow>) {
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  return (
    <div className="space-y-2">
      {rows.map((row) => {
        const isRank = row.item.startsWith("rank:");
        return (
          <div key={row.id} className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Combobox
                options={scopeOptions}
                value={row.scope}
                onChange={(value) => update(row.id, { scope: value, item: "" })}
                placeholder="Scope"
                searchPlaceholder="Search"
                aria-label="Scope"
              />
              <Combobox
                options={itemOptionsFor(row.scope)}
                value={row.item}
                onChange={(value) => update(row.id, { item: value })}
                placeholder="Rank or department"
                searchPlaceholder="Search"
                emptyText="Nothing here"
                aria-label="Rank or department"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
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
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={rows.length === 1}
                onClick={() => onChange(rows.filter((r) => r.id !== row.id))}
              >
                <Trash2 aria-hidden className="size-4" />
                Remove
              </Button>
            </div>
          </div>
        );
      })}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, newTargetRow()])}>
        <Plus aria-hidden className="size-4" />
        Add another
      </Button>
    </div>
  );
}

/** Add more ranks/departments to an existing role group ("who gets @Role"). */
function AddToRoleDialog({
  connectionId,
  discordRoleId,
  roleName,
  guildName
}: {
  connectionId: string;
  discordRoleId: string;
  roleName: string;
  guildName: string | null;
}) {
  const { toast } = useToast();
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
        onSuccess: (res) => {
          toast({ title: `Added ${res.count} to @${roleName}`, variant: "success" });
          handleOpenChange(false);
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <Plus aria-hidden className="size-4" />
          Add who
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>Add to @{roleName}</DialogTitle>
              <DialogDescription>
                Choose ranks or departments that should also get this role
                {guildName ? ` in ${guildName}` : ""}.
              </DialogDescription>
            </DialogHeader>
            {create.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't add</AlertTitle>
                <AlertDescription>{errorMessage(create.error)}</AlertDescription>
              </Alert>
            ) : null}
            <TargetBuilder rows={rows} onChange={setRows} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={create.isPending}>
                Cancel
              </Button>
              <Button type="submit" loading={create.isPending} disabled={targets.length === 0}>
                {targets.length > 0 ? `Add ${targets.length}` : "Add"}
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NewMappingDialog({
  connections
}: {
  connections: DiscordConnection[];
}) {
  const { toast } = useToast();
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
      label: c.guildName ?? "Discord server",
      icon: <Hash aria-hidden className="size-4 shrink-0 text-muted-foreground" />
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
        onSuccess: (res) => {
          toast({ title: `Added ${res.count} mapping${res.count === 1 ? "" : "s"}`, variant: "success" });
          handleOpenChange(false);
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden className="size-4" />
          New mapping
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>New role mapping</DialogTitle>
              <DialogDescription>
                Give members Discord roles based on their ranks and departments.
              </DialogDescription>
            </DialogHeader>

            {create.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't add mappings</AlertTitle>
                <AlertDescription>{errorMessage(create.error)}</AlertDescription>
              </Alert>
            ) : null}

            <Field>
              <FieldLabel>Server</FieldLabel>
              <Combobox
                options={serverOptions}
                value={connectionId}
                onChange={(value) => {
                  setConnectionId(value);
                  setSelectedRoleIds([]);
                }}
                placeholder="Select a server"
                searchPlaceholder="Search servers"
                emptyText="No servers"
                aria-label="Server"
              />
            </Field>

            <Field>
              <FieldLabel>Who gets the role</FieldLabel>
              <TargetBuilder rows={rows} onChange={setRows} />
            </Field>

            <Field>
              <FieldLabel>Discord role(s)</FieldLabel>
              <Input
                value={roleSearch}
                onChange={(event) => setRoleSearch(event.target.value)}
                placeholder="Search roles"
                aria-label="Search roles"
              />
              <div className="mt-2 max-h-44 overflow-y-auto rounded-md border border-border">
                {roles.isPending ? (
                  <p className="p-3 text-sm text-muted-foreground">Loading roles…</p>
                ) : roles.isError ? (
                  <p className="p-3 text-sm text-destructive">Couldn't load roles.</p>
                ) : filteredRoles.length === 0 ? (
                  <p className="p-3 text-sm text-muted-foreground">No roles.</p>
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
                {count > 0 ? `Add ${count} mapping${count === 1 ? "" : "s"}` : "Add mappings"}
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ActivityCard() {
  const events = useDiscordEvents();

  return (
    <Card className="p-5">
      <p className="text-base font-semibold">Recent sync activity</p>
      <p className="mb-4 text-sm text-muted-foreground">
        The latest role syncs and any errors the bot reported.
      </p>

      {events.isPending ? (
        <LoadingState label="Loading activity…" />
      ) : events.isError ? (
        <ErrorState description={errorMessage(events.error)} onRetry={() => events.refetch()} />
      ) : (events.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">No sync activity yet.</p>
      ) : (
        <Stack gap="sm">
          {events.data.map((event) => (
            <div
              key={event.id}
              className="flex items-start justify-between gap-3 border-b border-border pb-2 last:border-0 last:pb-0"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      event.status === "ok"
                        ? "success"
                        : event.status === "error"
                          ? "destructive"
                          : "neutral"
                    }
                  >
                    {event.status}
                  </Badge>
                  <span className="text-sm text-foreground">{humanizeKind(event.kind)}</span>
                </div>
                {event.error ? (
                  <p className="text-xs text-destructive">{event.error}</p>
                ) : event.detail ? (
                  <p className="text-xs text-muted-foreground">{event.detail}</p>
                ) : null}
              </div>
              <span className="whitespace-nowrap text-xs text-muted-foreground">
                {formatDateTime(event.createdAt)}
              </span>
            </div>
          ))}
        </Stack>
      )}
    </Card>
  );
}

function humanizeKind(kind: string): string {
  switch (kind) {
    case "member_reconcile":
      return "Member sync";
    case "community_resync":
      return "Full resync";
    case "connection":
      return "Connection check";
    default:
      return kind;
  }
}
