import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Trash2 } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  Checkbox,
  Combobox,
  DepartmentPlate,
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
  FieldDescription,
  FieldLabel,
  Forbidden,
  IconButton,
  Input,
  LoadingState,
  PageHeader,
  RankInsignia,
  Stack,
  StatusIndicator,
  Switch,
  useToast,
  type DepartmentIdentity
} from "@open8/ui";

import {
  api,
  type DiscordConnection,
  type DiscordConnectionSettingsPatch,
  type DiscordMappingDirection,
  type DiscordMappingTarget,
  type DiscordRoleMapping
} from "../../lib/api";
import { errorMessage } from "@open8/api-client";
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
  useDiscordSyncPreview,
  useResyncDiscord,
  useUpdateDiscordConnectionSettings
} from "../../lib/discord";
import { formatDateTime } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { useCommunityContext } from "../communities/community-layout";

const installErrorMessages: Record<string, string> = {
  invalid_state: "That link expired. Add the server again.",
  bot_not_in_guild: "The bot wasn't added to the server. Go through all of Discord's steps.",
  no_guild: "You didn't choose a server in Discord.",
  install_failed: "The server couldn't be added. Try again in a moment.",
  access_denied: "You cancelled in Discord."
};

export function DiscordPage() {
  const { viewer } = useCommunityContext();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const discord = useDiscord({ enabled: viewer.canManageDiscord });
  const [reviewing, setReviewing] = useState(false);
  const review = () => setReviewing(true);

  useEffect(() => {
    const installError = searchParams.get("discordError");
    if (installError) {
      toast({
        title: "Couldn't add the server",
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
        <PageHeader title="Discord" />
        <Forbidden description="You don't have permission to manage Discord." />
      </Stack>
    );
  }

  const connections = discord.data?.connections ?? [];
  const hasConnection = connections.length > 0;

  return (
    <Stack gap="lg">
      <PageHeader
        title="Discord"
        actions={
          hasConnection ? (
            <>
              <Button variant="outline" onClick={review}>
                Review and sync
              </Button>
              <AddServerButton variant="outline" />
            </>
          ) : undefined
        }
      />

      {discord.isPending ? (
        <LoadingState label="Loading Discord status…" />
      ) : discord.isError ? (
        <ErrorState description={errorMessage(discord.error)} onRetry={() => discord.refetch()} />
      ) : !discord.data.appConfigured ? (
        <SetupSteps />
      ) : (
        <>
          <ServersSection connections={connections} onReview={review} />
          {hasConnection ? (
            <MappingsSection connections={connections} onReview={review} />
          ) : null}
          {hasConnection ? <Activity /> : null}
        </>
      )}
      <Dialog open={reviewing} onOpenChange={setReviewing}>
        <DialogContent className="sm:max-w-xl">
          <SyncReview onDone={() => setReviewing(false)} />
        </DialogContent>
      </Dialog>
    </Stack>
  );
}

/** What's missing before anyone can add the bot. */
function SetupSteps() {
  return (
    <Card className="max-w-2xl p-5 text-sm">
      <h2 className="text-[17px] font-semibold leading-6">Set up the Discord bot</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted-foreground marker:text-foreground">
        <li>
          Create an application at{" "}
          <a
            href="https://discord.com/developers/applications"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground underline underline-offset-2"
          >
            discord.com/developers
          </a>{" "}
          and turn on Server Members Intent for its bot.
        </li>
        <li>
          On the server that runs this site, put its values in the <Code>.env</Code> file:{" "}
          <Code>DISCORD_CLIENT_ID</Code>, <Code>DISCORD_CLIENT_SECRET</Code> and{" "}
          <Code>DISCORD_BOT_TOKEN</Code>. The comments in that file say which redirect addresses the
          application needs.
        </li>
        <li>
          Run <Code>docker compose up -d</Code>, then come back here to add the bot to your Discord
          server.
        </li>
      </ol>
    </Card>
  );
}

function Code({ children }: { children: string }) {
  return <code className="text-foreground">{children}</code>;
}

/** Shows what a sync would change in Discord, and runs it once staff confirm. */
function SyncReview({ onDone }: { onDone: () => void }) {
  const { toast } = useToast();
  const preview = useDiscordSyncPreview();
  const resync = useResyncDiscord();
  const servers = preview.data ?? [];

  return (
    <Stack gap="md">
      <DialogHeader>
        <DialogTitle>Review role changes</DialogTitle>
        <DialogDescription>Nothing changes in Discord until you sync.</DialogDescription>
      </DialogHeader>

      {preview.isFetching ? (
        <LoadingState label="Comparing roles with Discord…" />
      ) : preview.isError ? (
        <ErrorState description={errorMessage(preview.error)} onRetry={() => preview.refetch()} />
      ) : (
        <div className="max-h-96 space-y-4 overflow-y-auto">
          {servers.map((server) => (
            <div key={server.connectionId} className="space-y-2">
              <p className="text-sm font-semibold">{server.guildName ?? "Discord server"}</p>
              {server.error ? (
                <Alert variant="destructive">
                  <AlertTitle>Couldn't check this server</AlertTitle>
                  <AlertDescription>
                    {server.error}. Roles you added here stay off until you've reviewed them.
                  </AlertDescription>
                </Alert>
              ) : server.roles.length === 0 && server.renames.length === 0 ? (
                <p className="text-sm text-muted-foreground">Everyone already has the right roles.</p>
              ) : null}
              {server.roles.map((role) => (
                <div key={role.id} className="space-y-1 border-l-2 border-border pl-3 text-sm">
                  <p className="font-medium">@{role.name}</p>
                  <NameList label="gain it" names={role.gains} />
                  <NameList label="lose it" names={role.loses} destructive />
                </div>
              ))}
              <NameList label="get a new nickname" names={server.renames} />
            </div>
          ))}
        </div>
      )}

      {resync.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't start the sync</AlertTitle>
          <AlertDescription>{errorMessage(resync.error)}</AlertDescription>
        </Alert>
      ) : null}

      <DialogFooter>
        <Button variant="outline" onClick={onDone} disabled={resync.isPending}>
          Not now
        </Button>
        <Button
          loading={resync.isPending}
          disabled={preview.isFetching || preview.isError}
          onClick={() =>
            resync.mutate(
              servers.flatMap((server) => server.mappingIds),
              {
                onSuccess: () => {
                  toast({ title: "Sync started", variant: "success" });
                  onDone();
                }
              }
            )
          }
        >
          Sync now
        </Button>
      </DialogFooter>
    </Stack>
  );
}

function NameList({
  label,
  names,
  destructive
}: {
  label: string;
  names: string[];
  destructive?: boolean;
}) {
  if (names.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      <span className={destructive ? "font-medium text-destructive" : "font-medium text-foreground"}>
        {names.length} {label}:
      </span>{" "}
      {names.join(", ")}
    </p>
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
      {loading ? "Opening Discord…" : "Add a server"}
    </Button>
  );
}

function ServersSection({
  connections,
  onReview
}: {
  connections: DiscordConnection[];
  onReview: () => void;
}) {
  if (connections.length === 0) {
    return (
      <EmptyState
        title="No Discord servers yet"
        description="Add the bot to a server where you have the Manage Server permission."
        action={<AddServerButton />}
      />
    );
  }

  return (
    <Stack gap="md">
      {connections.map((connection) => (
        <ServerCard key={connection.id} connection={connection} onReview={onReview} />
      ))}
    </Stack>
  );
}

/** The CAD activity categories a server can log, mirroring the API's catalog. */
const CAD_LOG_OPTIONS = [
  { value: "duty", label: "Duty and unit status" },
  { value: "calls", label: "Calls" },
  { value: "bolos", label: "BOLOs" },
  { value: "records", label: "Records" }
];

function ServerCard({
  connection,
  onReview
}: {
  connection: DiscordConnection;
  onReview: () => void;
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
  const nicknameSync = connection.settings.nicknameSync === true;

  const patchSettings = (settings: DiscordConnectionSettingsPatch, onSuccess?: () => void) =>
    updateSettings.mutate(
      { connectionId: connection.id, settings },
      {
        onSuccess,
        onError: (err) =>
          toast({ title: errorMessage(err), variant: "destructive" })
      }
    );

  const channelOptions = [
    { value: "", label: "Off" },
    ...(channels.data ?? []).map((channel) => ({
      value: channel.id,
      label: channel.parentName ? `#${channel.name} (${channel.parentName})` : `#${channel.name}`
    }))
  ];
  const cadLogEvents = Array.isArray(connection.settings.cadLogEvents)
    ? connection.settings.cadLogEvents
    : [];

  const problem = !inGuild
    ? "The bot isn't in this server anymore. Add the server again to bring it back."
    : !canManageRoles
      ? "The bot can't give out roles here. In the server's settings, allow it to manage roles and move its role above the ones it gives out. Then sync again."
      : connection.lastError;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-5">
        <div className="min-w-0">
          <h2 className="break-words text-[17px] font-semibold leading-6">
            {connection.guildName ?? "Discord server"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {connection.lastSyncedAt
              ? `Last synced ${formatDateTime(connection.lastSyncedAt)}`
              : "Not synced yet"}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          loading={disconnect.isPending}
          disabled={connection.status === "disconnected"}
          onClick={() =>
            confirm({
              title: `Disconnect ${connection.guildName ?? "this server"}?`,
              description:
                "Roles stop syncing, and what you set up for this server is removed. People keep the roles they already have.",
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

      {problem ? (
        <div className="px-5 pb-5">
          <Alert variant="destructive">
            <AlertDescription>{problem}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      <label className="flex cursor-pointer items-center justify-between gap-4 border-t border-border px-5 py-3">
        <span>
          <span className="block text-sm font-semibold">Sync nicknames</span>
          <span className="block text-sm text-muted-foreground">
            Gives members the same name in Discord as on this site.
          </span>
        </span>
        <Switch
          checked={nicknameSync}
          disabled={updateSettings.isPending}
          onCheckedChange={(checked) =>
            patchSettings({ nicknameSync: checked }, checked ? onReview : undefined)
          }
          aria-label="Sync nicknames"
        />
      </label>

      <div className="grid gap-x-6 gap-y-4 border-t border-border p-5 md:grid-cols-3">
        <ChannelField
          label="Announcements"
          description="Where published announcements are posted. They mention the roles they're for."
          options={channelOptions}
          value={connection.settings.announcementChannelId}
          onChange={(announcementChannelId) => patchSettings({ announcementChannelId })}
        />
        <ChannelField
          label="Members and applications"
          description="People joining and leaving, and new applications with buttons to review them."
          options={channelOptions}
          value={connection.settings.logChannelId}
          onChange={(logChannelId) => patchSettings({ logChannelId })}
        />
        <div>
          <ChannelField
            label="CAD"
            description="What happens in the CAD."
            options={channelOptions}
            value={connection.settings.cadLogChannelId}
            onChange={(cadLogChannelId) =>
              patchSettings({
                cadLogChannelId,
                // The first channel gets everything; unchecking narrows it.
                ...(cadLogChannelId && cadLogEvents.length === 0
                  ? { cadLogEvents: CAD_LOG_OPTIONS.map((option) => option.value) }
                  : {})
              })
            }
          />
          {connection.settings.cadLogChannelId ? (
            <div className="mt-3 flex flex-col gap-2">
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
                    aria-label={option.label}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      {dialog}
    </Card>
  );
}

function ChannelField({
  label,
  description,
  options,
  value,
  onChange
}: {
  label: string;
  description: string;
  options: { value: string; label: string }[];
  value: string | null | undefined;
  onChange: (channelId: string | null) => void;
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Combobox
        options={options}
        value={value ?? ""}
        onChange={(channelId) => onChange(channelId || null)}
        placeholder="Off"
        searchPlaceholder="Search channels"
      />
      <FieldDescription>{description}</FieldDescription>
    </Field>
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

const COMMUNITY_SCOPE = "__community__";

function departmentOption(department: DepartmentIdentity & { id: string }) {
  return {
    value: department.id,
    label: department.name,
    icon: <DepartmentPlate department={department} />
  };
}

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
function AddToRoleDialog({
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

function NewMappingDialog({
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

/** The bot's latest syncs, so a failed one can be found. */
function Activity() {
  const events = useDiscordEvents();

  return (
    <section>
      <h2 className="mb-3 text-[17px] font-semibold leading-6">Latest syncs</h2>
      {events.isPending ? (
        <LoadingState label="Loading syncs…" />
      ) : events.isError ? (
        <ErrorState description={errorMessage(events.error)} onRetry={() => events.refetch()} />
      ) : events.data.length === 0 ? (
        <EmptyState title="Nothing has synced yet" />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {events.data.map((event) => (
              <li key={event.id} className="flex items-start justify-between gap-4 px-5 py-2.5 text-sm">
                <div className="min-w-0">
                  <span className="flex flex-wrap items-center gap-x-3">
                    {KIND_LABELS[event.kind] ?? "Sync"}
                    {event.status === "error" ? (
                      <StatusIndicator tone="error" label="Failed" />
                    ) : null}
                  </span>
                  {event.error || event.detail ? (
                    <p className="break-words text-muted-foreground">{event.error ?? event.detail}</p>
                  ) : null}
                </div>
                <time dateTime={event.createdAt} className="shrink-0 text-muted-foreground">
                  {formatDateTime(event.createdAt)}
                </time>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

const KIND_LABELS: Record<string, string> = {
  member_reconcile: "One member's roles",
  community_resync: "Everyone's roles",
  connection: "Connection to the server"
};
