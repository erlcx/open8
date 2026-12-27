import { useMemo, useState } from "react";
import { MoreVertical } from "lucide-react";
import type { RadioParticipant } from "@open8/types";
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Input,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  useToast,
  type ConfirmDialogState
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { useRadioActions } from "../../lib/actions";
import { radioKeys, useRadioTree } from "../../lib/radio";
import { toggleCategoryCollapsed, useRadioSettings } from "../../lib/settings";
import { api, type RadioCategory, type RadioChannelNode } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import type { ListenedChannel } from "../../lib/voice/voice-engine";
import { useTalking, useVoice } from "./voice-context";
import { usePresence } from "./presence-context";
import { useTalk } from "./talk-context";
import { ParticipantRow } from "./participant";
import { ChannelFormDialog } from "./manage/channel-form-dialog";
import { CategoryFormDialog } from "./manage/category-form-dialog";
import { AccessRulesDialog } from "./manage/access-rules-dialog";
import { MoveMemberDialog } from "./moderation/move-member-dialog";

/** Below this many channels, looking is faster than typing. */
const SEARCH_FROM = 10;

/** The channels of a category, or those without one, in their order. */
function channelsOf(channels: RadioChannelNode[], categoryId: string | null): RadioChannelNode[] {
  return channels
    .filter((channel) => channel.categoryId === categoryId)
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
}

/**
 * Every channel the member can see. Clicking one joins it, or switches to it, and Listen hears
 * it beside the one they're on. Staff find
 * everything they can do to a channel in its menu.
 */
export function ChannelList({ onPicked }: { onPicked: () => void }) {
  const tree = useRadioTree().data;
  const settings = useRadioSettings();
  const { byChannel, listenersByChannel, connected } = usePresence();
  const actions = useRadioActions();
  const { toast } = useToast();

  const [search, setSearch] = useState("");
  /** Channels whose people staff asked to see without being on them. */
  const [peeked, setPeeked] = useState<ReadonlySet<string>>(new Set());
  const [channelDialog, setChannelDialog] = useState<{
    channel?: RadioChannelNode;
    defaultCategoryId?: string | null;
  } | null>(null);
  const [categoryDialog, setCategoryDialog] = useState<{ category?: RadioCategory } | null>(null);
  const [accessDialog, setAccessDialog] = useState<RadioChannelNode | null>(null);
  const [moveDialog, setMoveDialog] = useState<RadioParticipant | null>(null);
  const [confirm, setConfirm] = useState<ConfirmDialogState | null>(null);

  const term = search.trim().toLowerCase();
  const groups = useMemo(() => {
    if (!tree) return [];
    const matches = (channel: RadioChannelNode) =>
      channel.name.toLowerCase().includes(term) ||
      (byChannel.get(channel.id) ?? []).some((person) =>
        `${person.callsign ?? ""} ${person.name}`.toLowerCase().includes(term)
      );
    const channelsIn = (categoryId: string | null) =>
      channelsOf(tree.channels, categoryId).filter((channel) => !term || matches(channel));
    return [
      ...[...tree.categories]
        .sort((a, b) => a.position - b.position)
        .map((category) => ({ category, channels: channelsIn(category.id) })),
      { category: null, channels: channelsIn(null) }
    ];
  }, [tree, term, byChannel]);

  if (!tree) return null;

  const { canManage, canModerate } = tree.viewer;
  const collapsed = new Set(settings.collapsedCategoryIds);

  const moveTo = (channel: RadioChannelNode, position: number) =>
    void actions.moveChannel(channel.id, { position }).catch((err: unknown) => {
      toast({
        title: `Couldn't move ${channel.name}`,
        description: errorMessage(err),
        variant: "destructive"
      });
    });

  const channelMenu = (channel: RadioChannelNode) => {
    const people =
      (byChannel.get(channel.id)?.length ?? 0) + (listenersByChannel.get(channel.id)?.length ?? 0);
    const siblings = channelsOf(tree.channels, channel.categoryId);
    const place = siblings.indexOf(channel);
    const canPeek = canModerate && people > 0;
    if (!canManage && !canPeek) return null;
    return (
      <Menu label={`Options for ${channel.name}`}>
        {canPeek ? (
          <DropdownMenuItem
            onSelect={() =>
              setPeeked((current) => {
                const next = new Set(current);
                if (!next.delete(channel.id)) next.add(channel.id);
                return next;
              })
            }
          >
            {peeked.has(channel.id) ? "Hide who's on it" : "Show who's on it"}
          </DropdownMenuItem>
        ) : null}
        {canManage ? (
          <>
            {canPeek ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem onSelect={() => setChannelDialog({ channel })}>Edit channel</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setAccessDialog(channel)}>Access rules</DropdownMenuItem>
            {siblings.length > 1 ? (
              <>
                <DropdownMenuItem
                  disabled={place === 0}
                  onSelect={() => moveTo(channel, place - 1)}
                >
                  Move up
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={place === siblings.length - 1}
                  onSelect={() => moveTo(channel, place + 1)}
                >
                  Move down
                </DropdownMenuItem>
              </>
            ) : null}
            <DropdownMenuItem onSelect={() => setConfirm(buildLockConfirm(channel, !channel.locked))}>
              {channel.locked ? "Unlock channel" : "Lock channel"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onSelect={() => setConfirm(buildDeleteChannelConfirm(channel))}>
              Delete channel
            </DropdownMenuItem>
          </>
        ) : null}
      </Menu>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {tree.channels.length > SEARCH_FROM ? (
        <div className="px-3 pt-3">
          <Input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Dispatch main"
            aria-label="Search channels and people"
            className="h-8"
          />
        </div>
      ) : null}

      <nav aria-label="Channels" className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3">
        {tree.channels.length === 0 && !canManage ? (
          <p className="px-3.5 py-2 text-sm text-muted-foreground">
            No channels yet. Staff can add them here.
          </p>
        ) : null}
        {term && groups.every((group) => group.channels.length === 0) ? (
          <p className="px-3.5 py-2 text-sm text-muted-foreground">Nothing matches “{search.trim()}”.</p>
        ) : null}

        {groups.map(({ category, channels }) => {
          // An empty category is only news to whoever can fill it.
          if (channels.length === 0 && (!category || term || !canManage)) return null;
          const isClosed = category !== null && collapsed.has(category.id) && !term;
          const peopleInside = channels.reduce(
            (sum, channel) => sum + (byChannel.get(channel.id)?.length ?? 0),
            0
          );
          return (
            <section key={category?.id ?? "other"} className="mb-4">
              {category ? (
                <div className="group/row flex h-8 items-center pr-1">
                  <button
                    type="button"
                    onClick={() => toggleCategoryCollapsed(category.id)}
                    aria-expanded={!isClosed}
                    className="flex min-w-0 flex-1 items-baseline gap-2 self-stretch rounded px-3.5 text-left text-sm font-semibold leading-8 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="truncate">{category.name}</span>
                    {isClosed ? (
                      <span className="shrink-0 font-normal">
                        {peopleInside > 0 ? `${peopleInside} hidden` : "Hidden"}
                      </span>
                    ) : null}
                  </button>
                  {canManage ? (
                    <Menu label={`Options for ${category.name}`}>
                      <DropdownMenuItem onSelect={() => setChannelDialog({ defaultCategoryId: category.id })}>
                        New channel
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setCategoryDialog({ category })}>Rename</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem destructive onSelect={() => setConfirm(buildDeleteCategoryConfirm(category))}>
                        Delete category
                      </DropdownMenuItem>
                    </Menu>
                  ) : null}
                </div>
              ) : null}
              {isClosed ? null : channels.length === 0 ? (
                <p className="px-3.5 py-1 text-[13px] text-muted-foreground">No channels.</p>
              ) : (
                channels.map((channel) => (
                  <ChannelRow
                    key={channel.id}
                    channel={channel}
                    peeked={peeked.has(channel.id) || Boolean(term)}
                    viewerId={tree.viewer.membershipId}
                    canModerate={canModerate}
                    isStaff={canManage || canModerate}
                    menu={channelMenu(channel)}
                    onPicked={onPicked}
                    onMoveMember={tree.channels.length > 1 ? setMoveDialog : null}
                  />
                ))
              )}
            </section>
          );
        })}
      </nav>

      {connected ? null : (
        <p role="status" className="px-6 py-2 text-[13px] text-warning">
          Reconnecting. This list may be out of date.
        </p>
      )}
      {canManage ? (
        <div className="flex shrink-0 flex-wrap gap-1 px-3 pb-3">
          <Button variant="ghost" size="sm" onClick={() => setChannelDialog({})}>
            New channel
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setCategoryDialog({})}>
            New category
          </Button>
        </div>
      ) : null}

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

/** A row's menu, out of sight until the row is pointed at. Always there on touch screens. */
function Menu({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          variant="ghost"
          size="sm"
          label={label}
          className="size-7 shrink-0 opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <MoreVertical aria-hidden />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

function ChannelRow({
  channel,
  peeked,
  viewerId,
  canModerate,
  isStaff,
  menu,
  onPicked,
  onMoveMember
}: {
  channel: RadioChannelNode;
  peeked: boolean;
  viewerId: string;
  canModerate: boolean;
  isStaff: boolean;
  menu: React.ReactNode;
  onPicked: () => void;
  onMoveMember: ((participant: RadioParticipant) => void) | null;
}) {
  const { voice, join } = useVoice();
  const { byChannel, listenersByChannel } = usePresence();
  const people = byChannel.get(channel.id) ?? [];
  const listeners = listenersByChannel.get(channel.id) ?? [];
  const talkingHere = useTalking();
  const listened = voice.listening.find((entry) => entry.channelId === channel.id);

  const isOn = voice.activeChannelId === channel.id;
  const talking = isOn
    ? talkingHere
    : new Set(listened?.transmitters.map((person) => person.membershipId));
  const label = (person: RadioParticipant) => person.callsign ?? person.name;
  const isFull =
    !isOn && !isStaff && channel.userLimit !== null && people.length >= channel.userLimit;
  const canJoin = channel.capability.canJoin && !isFull;
  const count = channel.userLimit === null ? people.length : `${people.length}/${channel.userLimit}`;

  return (
    <div>
      <div
        className={cn(
          "group/row flex h-10 items-center rounded pr-1",
          isOn ? "bg-secondary" : canJoin && "hover:bg-accent/60"
        )}
      >
        <button
          type="button"
          disabled={!canJoin}
          aria-current={isOn ? "true" : undefined}
          title={channel.description ?? undefined}
          onClick={() => {
            if (!isOn) join(channel);
            onPicked();
          }}
          className={cn(
            "min-w-0 flex-1 self-stretch truncate rounded px-3.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
            isOn && "font-semibold",
            !canJoin && "text-muted-foreground"
          )}
        >
          {channel.name}
        </button>
        {isOn || !channel.capability.canJoin ? null : (
          <ListenButton channel={channel} listened={listened} />
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <span className={cn("shrink-0 px-2 text-sm tabular-nums", !isOn && "text-muted-foreground")}>
              {channel.locked ? "Locked" : isFull ? "Full" : null}
              {channel.locked && people.length === 0 ? null : (
                <span className={cn((channel.locked || isFull) && "ml-2")}>
                  {count}
                  <span className="sr-only"> on this channel</span>
                </span>
              )}
            </span>
          </TooltipTrigger>
          {people.length + listeners.length > 0 && !isOn ? (
            <TooltipContent side="right">
              {people.map(label).join(", ")}
              {listeners.length > 0 ? (
                <span className="block">Only listening: {listeners.map(label).join(", ")}</span>
              ) : null}
            </TooltipContent>
          ) : null}
        </Tooltip>
        {menu}
      </div>

      {(isOn || peeked) && people.length > 0 ? (
        <ul aria-label={`On ${channel.name}`} className="py-1">
          {people.map((participant) => (
            <ParticipantRow
              key={participant.membershipId}
              participant={participant}
              isTalking={isOn && talking.has(participant.membershipId)}
              isSelf={participant.membershipId === viewerId}
              canModerate={canModerate}
              quality={isOn ? voice.quality[participant.membershipId] : undefined}
              onMove={onMoveMember && (() => onMoveMember(participant))}
            />
          ))}
        </ul>
      ) : null}
      {(isOn || peeked) && listeners.length > 0 ? (
        <div className="pb-1">
          <p className="pl-6 text-[13px] leading-7 text-muted-foreground">Only listening</p>
          <ul aria-label={`Only listening to ${channel.name}`}>
            {listeners.map((participant) => (
              <ParticipantRow
                key={participant.membershipId}
                participant={participant}
                isTalking={false}
                isSelf={participant.membershipId === viewerId}
                canModerate={canModerate}
                onMove={null}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Hears a channel without leaving the one they're on. While it's on, the word gives way to
 * whoever is talking there.
 */
function ListenButton({
  channel,
  listened
}: {
  channel: RadioChannelNode;
  listened: ListenedChannel | undefined;
}) {
  const { voice, setListening } = useVoice();
  const { heard } = useTalk();
  const talker = voice.deafened
    ? undefined
    : heard.find((entry) => entry.channelId === channel.id)?.short;
  const label = !listened
    ? `Listen to ${channel.name}`
    : talker
      ? `${talker} is talking on ${channel.name}. Stop listening`
      : `Stop listening to ${channel.name}`;

  return (
    <button
      type="button"
      aria-label={label}
      title={listened ? "Stop listening" : "Hear it beside the channel you're on"}
      onClick={() => setListening(channel, !listened)}
      className={cn(
        "h-7 max-w-24 shrink-0 truncate rounded px-1.5 text-[13px] outline-none hover:bg-foreground/10 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring",
        !listened &&
          "text-muted-foreground opacity-0 group-hover/row:opacity-100 [@media(hover:none)]:opacity-100",
        listened?.state === "reconnecting" && "text-warning",
        talker && "text-callsign text-success"
      )}
    >
      {!listened ? "Listen" : listened.state === "reconnecting" ? "Reconnecting" : (talker ?? "Listening")}
    </button>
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
