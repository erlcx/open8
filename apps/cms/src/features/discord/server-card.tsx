import {
  Alert,
  AlertDescription,
  Button,
  Card,
  Checkbox,
  Combobox,
  Field,
  FieldDescription,
  FieldLabel,
  Switch,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { DiscordConnection, DiscordConnectionSettingsPatch } from "../../lib/api";
import {
  useDisconnectDiscordConnection,
  useDiscordConnectionChannels,
  useUpdateDiscordConnectionSettings
} from "../../lib/discord";
import { formatDateTime } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";

/** The CAD activity categories a server can log, mirroring the API's catalog. */
const CAD_LOG_OPTIONS = [
  { value: "duty", label: "Duty and unit status" },
  { value: "calls", label: "Calls" },
  { value: "bolos", label: "BOLOs" },
  { value: "records", label: "Records" }
];

export function ServerCard({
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
