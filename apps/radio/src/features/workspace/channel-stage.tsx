import { useState } from "react";
import {
  Hash,
  Headphones,
  Lock,
  MicOff,
  Radio,
  ShieldAlert,
  Users,
  Volume2,
  Zap
} from "lucide-react";
import type { RadioParticipant } from "@open8/types";
import { radioTransmitModeDescriptions, radioTransmitModeLabels } from "@open8/types";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  EmptyState,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn
} from "@open8/ui";

import { useRadioTree } from "../../lib/radio";
import { floorHolder } from "../../lib/voice/floor";
import type { RadioChannelNode } from "../../lib/api";
import { useVoice } from "./voice-context";
import { usePresence } from "./presence-context";
import { ParticipantTile } from "./participant";
import { MoveMemberDialog } from "./moderation/move-member-dialog";

/**
 * The main pane: one channel at a time, showing everyone on it as a face with their
 * callsign, who is talking, and who has been silenced — plus the single Join/Leave
 * action. Browsing a channel is deliberately separate from being connected to one, so
 * a dispatcher can see who's on a net without joining it and dropping their own.
 */
export function ChannelStage({
  channel
}: {
  channel: RadioChannelNode | null;
}) {
  const { voice, join, leave } = useVoice();
  const { byChannel, connected: presenceConnected } = usePresence();
  const tree = useRadioTree().data;
  const [moveTarget, setMoveTarget] = useState<RadioParticipant | null>(null);

  if (!tree) return null;

  if (!channel) {
    return <NoChannelSelected />;
  }

  const participants = byChannel.get(channel.id) ?? [];
  const cap = channel.capability;
  const isConnected =
    voice.activeChannelId === channel.id && voice.connectionState !== "disconnected";
  const isConnecting = isConnected && voice.connectionState === "connecting";
  const connectedElsewhere =
    voice.activeChannelId !== null &&
    voice.activeChannelId !== channel.id &&
    voice.connectionState !== "disconnected";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-start gap-4 border-b border-border px-6 py-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {channel.locked ? (
              <Lock className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            ) : (
              <Hash className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            )}
            <h1 className="truncate text-xl font-semibold tracking-heading">{channel.name}</h1>
            {channel.isDefault ? <Badge variant="neutral">Default</Badge> : null}
          </div>
          {channel.description ? (
            <p className="mt-1 text-sm text-muted-foreground">{channel.description}</p>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge variant="neutral" className="gap-1">
              <Users className="size-3" aria-hidden />
              {participants.length}
              {channel.userLimit != null ? ` / ${channel.userLimit}` : ""}
            </Badge>
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant={channel.transmitMode === "single" ? "info" : "neutral"}>
                  {radioTransmitModeLabels[channel.transmitMode]}
                </Badge>
              </TooltipTrigger>
              <TooltipContent>{radioTransmitModeDescriptions[channel.transmitMode]}</TooltipContent>
            </Tooltip>
            {cap.priority ? (
              <Badge variant="warning" className="gap-1">
                <Zap className="size-3" aria-hidden />
                You have priority
              </Badge>
            ) : null}
            {cap.canJoin && !cap.canSpeak && !cap.mutedByStaff ? (
              <Badge variant="outline" className="gap-1">
                <Headphones className="size-3" aria-hidden />
                Listen only
              </Badge>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isConnected ? (
            <Button variant="outline" onClick={() => leave()} loading={isConnecting}>
              Leave channel
            </Button>
          ) : cap.lockedOut ? (
            <Button disabled>Locked</Button>
          ) : cap.canJoin ? (
            <Button onClick={() => join(channel.id, channel.name)}>
              {connectedElsewhere ? "Switch here" : "Join channel"}
            </Button>
          ) : null}
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
        {tree.viewer.mutedByStaff ? (
          <Alert variant="destructive" icon={<ShieldAlert aria-hidden />}>
            <AlertTitle>You're muted on radio</AlertTitle>
            <AlertDescription>
              Staff have muted you, so you can listen but not transmit on any channel. It stays in
              place when you rejoin or switch channels.
            </AlertDescription>
          </Alert>
        ) : null}

        {cap.lockedOut ? (
          <Alert icon={<Lock aria-hidden />}>
            <AlertTitle>This channel is locked</AlertTitle>
            <AlertDescription>
              Only staff who can moderate or manage Radio can join while it's locked.
            </AlertDescription>
          </Alert>
        ) : null}

        {!presenceConnected ? (
          <Alert variant="warning" icon={<Radio aria-hidden />}>
            <AlertTitle>Reconnecting to presence…</AlertTitle>
            <AlertDescription>
              Who's on which channel may be out of date until this reconnects. Your own voice
              connection is unaffected.
            </AlertDescription>
          </Alert>
        ) : null}

        {isConnected && voice.transmitMode === "single" ? <FloorStatus /> : null}

        {participants.length === 0 ? (
          <EmptyState
            icon={<Radio aria-hidden />}
            title="Nobody on this channel"
            description={
              cap.canJoin
                ? "Join and you'll be the first one on it."
                : "You don't have access to join this channel."
            }
          />
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {participants.map((participant) => (
              <ParticipantTile
                key={participant.membershipId}
                participant={participant}
                isSpeaking={isConnected && voice.speaking.includes(participant.membershipId)}
                isSelf={participant.membershipId === voice.selfMembershipId}
                canModerate={tree.viewer.canModerate}
                quality={isConnected ? voice.quality[participant.membershipId] : undefined}
                channels={tree.channels}
                onMove={() => setMoveTarget(participant)}
              />
            ))}
          </div>
        )}
      </div>

      {moveTarget ? (
        <MoveMemberDialog
          participant={moveTarget}
          channels={tree.channels}
          open
          onOpenChange={(open) => (!open ? setMoveTarget(null) : undefined)}
        />
      ) : null}
    </div>
  );
}

/**
 * On a one-at-a-time channel, who holds the floor right now — the thing that decides
 * whether pressing the key will do anything.
 */
function FloorStatus() {
  const { voice } = useVoice();
  const holder = floorHolder(voice.transmitters);

  if (voice.transmitting) {
    return (
      <div className="flex items-center gap-2 rounded-md bg-info/10 px-3 py-2 text-sm text-info">
        <Volume2 className="size-4 shrink-0" aria-hidden />
        You have the floor.
      </div>
    );
  }

  if (voice.floorBlockedBy) {
    return (
      <div className="flex items-center gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm text-warning">
        <MicOff className="size-4 shrink-0" aria-hidden />
        Channel busy — {voice.floorBlockedBy} is talking. Release and try again.
      </div>
    );
  }

  if (holder) {
    return (
      <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
        <Volume2 className="size-4 shrink-0" aria-hidden />
        {holder.displayName} has the floor
        {holder.priority ? " (priority)" : ""}.
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
      <Radio className="size-4 shrink-0" aria-hidden />
      Floor is clear.
    </div>
  );
}

/**
 * The landing state before a channel is picked. Rather than an empty box it shows
 * where people actually are, so the first click is an informed one.
 */
function NoChannelSelected() {
  const tree = useRadioTree().data;
  const { byChannel } = usePresence();
  if (!tree) return null;

  const active = tree.channels
    .map((channel) => ({ channel, people: byChannel.get(channel.id) ?? [] }))
    .filter((entry) => entry.people.length > 0)
    .sort((a, b) => b.people.length - a.people.length);

  const totalOnline = active.reduce((total, entry) => total + entry.people.length, 0);

  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-md text-center">
        <Radio className="mx-auto size-8 text-info" aria-hidden />
        <h1 className="mt-3 text-lg font-semibold">
          {totalOnline === 0
            ? "Nobody is on the radio"
            : `${totalOnline} ${totalOnline === 1 ? "person" : "people"} on the radio`}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {active.length === 0
            ? "Pick a channel on the left to see who's on it and join."
            : "Pick a channel on the left, or jump straight to one that's busy."}
        </p>

        {active.length > 0 ? (
          <ul className="mt-5 space-y-1.5 text-left">
            {active.slice(0, 5).map(({ channel, people }) => (
              <li
                key={channel.id}
                className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2"
              >
                <Hash className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{channel.name}</span>
                <span
                  className={cn(
                    "shrink-0 text-xs tabular-nums text-muted-foreground"
                  )}
                >
                  {people.length}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
