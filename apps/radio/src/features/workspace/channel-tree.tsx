import { useMemo, useState } from "react";
import {
  ChevronRight,
  FolderPlus,
  Lock,
  MoreVertical,
  Plus,
  Search,
  Volume2,
  X
} from "lucide-react";
import type { RadioParticipant } from "@open8/types";
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  IconButton,
  Input,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  type ConfirmDialogState
} from "@open8/ui";

import { radioKeys, useRadioTree } from "../../lib/radio";
import { toggleCategoryCollapsed, useRadioSettings } from "../../lib/settings";
import { api, type RadioCategory, type RadioChannelNode } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { useTalking, useVoice } from "./voice-context";
import { usePresence } from "./presence-context";
import { ParticipantAvatar, ParticipantRow } from "./participant";
import { ChannelFormDialog } from "./manage/channel-form-dialog";
import { CategoryFormDialog } from "./manage/category-form-dialog";
import { AccessRulesDialog } from "./manage/access-rules-dialog";
import { MoveMemberDialog } from "./moderation/move-member-dialog";

/**
 * The channel sidebar: every channel the member can see, grouped by category, with
 * whoever is connected listed underneath. It is the app's primary navigation — the
 * selected channel drives the stage on the right — and it stays mounted for the whole
 * session so joining, moderating, and browsing never tear down the voice connection.
 */
export function ChannelTree({
  selectedChannelId,
  onSelectChannel
}: {
  selectedChannelId: string | null;
  onSelectChannel: (channel: RadioChannelNode) => void;
}) {
  const treeQuery = useRadioTree();
  const tree = treeQuery.data;
  const settings = useRadioSettings();
  const { byChannel } = usePresence();

  const [search, setSearch] = useState("");
  const [channelDialog, setChannelDialog] = useState<{
    channel?: RadioChannelNode;
    defaultCategoryId?: string | null;
  } | null>(null);
  const [categoryDialog, setCategoryDialog] = useState<{ category?: RadioCategory } | null>(null);
  const [accessDialog, setAccessDialog] = useState<RadioChannelNode | null>(null);
  const [moveDialog, setMoveDialog] = useState<RadioParticipant | null>(null);
  const [confirm, setConfirm] = useState<ConfirmDialogState | null>(null);

  const collapsed = useMemo(
    () => new Set(settings.collapsedCategoryIds),
    [settings.collapsedCategoryIds]
  );

  const grouped = useMemo(() => {
    if (!tree) return null;
    const term = search.trim().toLowerCase();
    const matches = (channel: RadioChannelNode) =>
      !term ||
      channel.name.toLowerCase().includes(term) ||
      (channel.description ?? "").toLowerCase().includes(term) ||
      (byChannel.get(channel.id) ?? []).some((p) =>
        `${p.callsign ?? ""} ${p.name}`.toLowerCase().includes(term)
      );

    const categories = [...tree.categories].sort((a, b) => a.position - b.position);
    const byCategory = new Map<string | null, RadioChannelNode[]>();
    for (const channel of tree.channels) {
      if (!matches(channel)) continue;
      const key = channel.categoryId ?? null;
      const list = byCategory.get(key) ?? [];
      list.push(channel);
      byCategory.set(key, list);
    }
    for (const list of byCategory.values()) {
      list.sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
    }
    return { categories, byCategory, filtered: term.length > 0 };
  }, [tree, search, byChannel]);

  if (!tree || !grouped) return null;

  const canManage = tree.viewer.canManage;
  const uncategorized = grouped.byCategory.get(null) ?? [];
  const visibleCount = Array.from(grouped.byCategory.values()).reduce(
    (total, list) => total + list.length,
    0
  );
  const nothingAtAll = tree.channels.length === 0 && tree.categories.length === 0;

  const rowProps = {
    canManage,
    canModerate: tree.viewer.canModerate,
    allChannels: tree.channels,
    selectedChannelId,
    onSelectChannel,
    onEditChannel: (channel: RadioChannelNode) => setChannelDialog({ channel }),
    onEditAccess: setAccessDialog,
    onDeleteChannel: (channel: RadioChannelNode) =>
      setConfirm(buildDeleteChannelConfirm(channel)),
    onLockChannel: (channel: RadioChannelNode, locked: boolean) =>
      setConfirm(buildLockConfirm(channel, locked)),
    onMoveMember: setMoveDialog
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 px-4 pb-2 pt-4">
        <h2 className="flex-1 truncate text-lg font-bold">Channels</h2>
        {canManage ? (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <IconButton
                  variant="ghost"
                  size="sm"
                  label="New category"
                  onClick={() => setCategoryDialog({})}
                >
                  <FolderPlus aria-hidden />
                </IconButton>
              </TooltipTrigger>
              <TooltipContent>New category</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <IconButton
                  variant="ghost"
                  size="sm"
                  label="New channel"
                  onClick={() => setChannelDialog({})}
                >
                  <Plus aria-hidden />
                </IconButton>
              </TooltipTrigger>
              <TooltipContent>New channel</TooltipContent>
            </Tooltip>
          </>
        ) : null}
      </div>

      {tree.channels.length > 4 ? (
        <div className="relative px-4 pb-2">
          <Search
            className="pointer-events-none absolute left-6 top-4 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Dispatch"
            aria-label="Search channels and people"
            className="h-8 pl-7 pr-7 text-sm"
          />
          {search ? (
            <IconButton
              variant="ghost"
              size="sm"
              label="Clear search"
              className="absolute right-5 top-4 size-6 -translate-y-1/2"
              onClick={() => setSearch("")}
            >
              <X aria-hidden />
            </IconButton>
          ) : null}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {nothingAtAll ? (
          <EmptyState
            title="No channels yet"
            description={
              canManage
                ? "Create one so people can talk."
                : "Staff haven't set any up."
            }
            action={
              canManage ? (
                <Button size="sm" onClick={() => setChannelDialog({})}>
                  <Plus aria-hidden />
                  New channel
                </Button>
              ) : undefined
            }
          />
        ) : visibleCount === 0 ? (
          <p className="px-2 py-4 text-sm text-muted-foreground">
            No channels or people match “{search.trim()}”.
          </p>
        ) : (
          <div className="space-y-1 py-1">
            {grouped.categories.map((category) => {
              const channels = grouped.byCategory.get(category.id) ?? [];
              // A search hit inside a collapsed category still needs to be findable.
              const isCollapsed = collapsed.has(category.id) && !grouped.filtered;
              if (channels.length === 0 && grouped.filtered) return null;
              return (
                <section key={category.id}>
                  <div className="group flex items-center gap-1 px-1">
                    <button
                      type="button"
                      onClick={() => toggleCategoryCollapsed(category.id)}
                      aria-expanded={!isCollapsed}
                      className="flex min-w-0 flex-1 items-center gap-1 rounded px-1 py-1 text-label outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronRight
                        className={cn(
                          "size-3 shrink-0 transition-transform",
                          !isCollapsed && "rotate-90"
                        )}
                        aria-hidden
                      />
                      <span className="truncate">{category.name}</span>
                    </button>
                    {canManage ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <IconButton
                            variant="ghost"
                            size="sm"
                            label={`Manage ${category.name}`}
                            className="size-6 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                          >
                            <MoreVertical aria-hidden />
                          </IconButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => setChannelDialog({ defaultCategoryId: category.id })}
                          >
                            <Plus aria-hidden />
                            Add channel
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setCategoryDialog({ category })}>
                            Rename
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            destructive
                            onSelect={() =>
                              setConfirm(buildDeleteCategoryConfirm(category))
                            }
                          >
                            Delete category
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </div>

                  {isCollapsed ? (
                    <CollapsedSummary channels={channels} />
                  ) : channels.length === 0 ? (
                    <p className="px-3 py-1 text-sm text-muted-foreground">No channels yet.</p>
                  ) : (
                    channels.map((channel) => (
                      <ChannelRow key={channel.id} channel={channel} {...rowProps} />
                    ))
                  )}
                </section>
              );
            })}

            {uncategorized.length > 0 ? (
              <section>
                {grouped.categories.length > 0 ? (
                  <p className="px-2 py-1 text-label">Other channels</p>
                ) : null}
                {uncategorized.map((channel) => (
                  <ChannelRow key={channel.id} channel={channel} {...rowProps} />
                ))}
              </section>
            ) : null}
          </div>
        )}
      </div>

      {/* Management + moderation dialogs */}
      <ChannelFormDialog
        categories={tree.categories}
        channel={channelDialog?.channel}
        defaultCategoryId={channelDialog?.defaultCategoryId}
        open={channelDialog !== null}
        onOpenChange={(open) => (!open ? setChannelDialog(null) : undefined)}
      />
      <CategoryFormDialog
        category={categoryDialog?.category}
        open={categoryDialog !== null}
        onOpenChange={(open) => (!open ? setCategoryDialog(null) : undefined)}
      />
      {accessDialog ? (
        <AccessRulesDialog
          channel={accessDialog}
          open
          onOpenChange={(open) => (!open ? setAccessDialog(null) : undefined)}
        />
      ) : null}
      {moveDialog ? (
        <MoveMemberDialog
          participant={moveDialog}
          channels={tree.channels}
          open
          onOpenChange={(open) => (!open ? setMoveDialog(null) : undefined)}
        />
      ) : null}
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

/** Faces of everyone inside a collapsed category, so collapsing never hides activity. */
function CollapsedSummary({ channels }: { channels: RadioChannelNode[] }) {
  const { byChannel } = usePresence();
  const people = channels.flatMap((channel) => byChannel.get(channel.id) ?? []);
  if (people.length === 0) return null;
  return (
    <div className="flex items-center gap-1 px-3 pb-1 pt-0.5">
      <div className="flex -space-x-1.5">
        {people.slice(0, 6).map((participant) => (
          <ParticipantAvatar
            key={participant.membershipId}
            participant={participant}
            isSpeaking={false}
            size="sm"
          />
        ))}
      </div>
      {people.length > 6 ? (
        <span className="text-xs tabular-nums text-muted-foreground">+{people.length - 6}</span>
      ) : null}
    </div>
  );
}

// --- channel row -----------------------------------------------------------

interface ChannelRowProps {
  channel: RadioChannelNode;
  canManage: boolean;
  canModerate: boolean;
  allChannels: RadioChannelNode[];
  selectedChannelId: string | null;
  onSelectChannel: (channel: RadioChannelNode) => void;
  onEditChannel: (channel: RadioChannelNode) => void;
  onEditAccess: (channel: RadioChannelNode) => void;
  onDeleteChannel: (channel: RadioChannelNode) => void;
  onLockChannel: (channel: RadioChannelNode, locked: boolean) => void;
  onMoveMember: (participant: RadioParticipant) => void;
}

function ChannelRow({
  channel,
  canManage,
  canModerate,
  allChannels,
  selectedChannelId,
  onSelectChannel,
  onEditChannel,
  onEditAccess,
  onDeleteChannel,
  onLockChannel,
  onMoveMember
}: ChannelRowProps) {
  const { voice, join } = useVoice();
  const { byChannel } = usePresence();
  const talking = useTalking();
  const participants = byChannel.get(channel.id) ?? [];

  const isConnected =
    voice.activeChannelId === channel.id && voice.connectionState !== "disconnected";
  const isSelected = selectedChannelId === channel.id;
  const cap = channel.capability;
  const full =
    channel.userLimit != null && participants.length >= channel.userLimit && !canModerate && !canManage;

  return (
    <div className="group/channel">
      <div
        className={cn(
          "flex min-h-9 items-center gap-2 rounded px-2",
          isSelected ? "bg-accent" : "hover:bg-accent/60"
        )}
      >
        <button
          type="button"
          onClick={() => onSelectChannel(channel)}
          // Double-click to join is the shortcut voice apps train people on; the
          // stage's Join button stays the discoverable path.
          onDoubleClick={() => (cap.canJoin && !isConnected ? join(channel.id, channel.name) : undefined)}
          className="flex min-w-0 flex-1 items-center gap-2 self-stretch rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {isConnected ? (
            <Volume2 className="size-4 shrink-0 text-success" aria-label="You're on this channel" />
          ) : null}
          <span className="truncate text-sm font-semibold">{channel.name}</span>
          {channel.locked ? (
            <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-label="Locked" />
          ) : null}
        </button>

        {participants.length > 0 || channel.userLimit != null ? (
          <span
            className={cn(
              "shrink-0 text-[13px] tabular-nums",
              full ? "text-warning" : "text-muted-foreground"
            )}
          >
            {full ? "Full " : ""}
            {participants.length}
            {channel.userLimit != null ? `/${channel.userLimit}` : ""}
          </span>
        ) : null}

        {canManage ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton
                variant="ghost"
                size="sm"
                label={`Manage ${channel.name}`}
                className="size-6 shrink-0 opacity-0 transition-opacity focus-visible:opacity-100 group-hover/channel:opacity-100"
              >
                <MoreVertical aria-hidden />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => onEditChannel(channel)}>Edit channel</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onEditAccess(channel)}>Access rules</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onLockChannel(channel, !channel.locked)}>
                {channel.locked ? "Unlock channel" : "Lock channel"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => onDeleteChannel(channel)}>
                Delete channel
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      {participants.length > 0 ? (
        <ul className="mb-2 ml-1 space-y-px">
          {participants.map((participant) => (
            <ParticipantRow
              key={participant.membershipId}
              participant={participant}
              isSpeaking={isConnected && talking.has(participant.membershipId)}
              isSelf={participant.membershipId === voice.selfMembershipId}
              canModerate={canModerate}
              quality={isConnected ? voice.quality[participant.membershipId] : undefined}
              channels={allChannels}
              onMove={() => onMoveMember(participant)}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// --- confirm builders ------------------------------------------------------
// The confirm dialog lives at the tree root (outside a row's hook scope), so these
// builders close over the entity and invalidate the community query
// scope on success. The ConfirmDialog closes itself once onConfirm resolves.

function invalidate() {
  return queryClient.invalidateQueries({ queryKey: radioKeys.scope });
}

function buildDeleteChannelConfirm(channel: RadioChannelNode): ConfirmDialogState {
  return {
    title: `Delete ${channel.name}?`,
    description: "Anyone on it is disconnected. This can't be undone.",
    confirmLabel: "Delete channel",
    destructive: true,
    onConfirm: async () => {
      await api.deleteChannel(channel.id);
      await invalidate();
    }
  };
}

function buildDeleteCategoryConfirm(category: RadioCategory): ConfirmDialogState {
  return {
    title: `Delete ${category.name}?`,
    description: "Its channels stay, without a category. This can't be undone.",
    confirmLabel: "Delete category",
    destructive: true,
    onConfirm: async () => {
      await api.deleteCategory(category.id);
      await invalidate();
    }
  };
}

function buildLockConfirm(channel: RadioChannelNode, locked: boolean): ConfirmDialogState {
  return {
    title: locked ? `Lock ${channel.name}?` : `Unlock ${channel.name}?`,
    description: locked
      ? "Everyone except staff is disconnected and can't rejoin until it's unlocked."
      : "People with access can join again.",
    confirmLabel: locked ? "Lock channel" : "Unlock channel",
    onConfirm: async () => {
      if (locked) await api.lockChannel(channel.id);
      else await api.unlockChannel(channel.id);
      await invalidate();
    }
  };
}
