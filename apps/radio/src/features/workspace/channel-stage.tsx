import { useState } from "react";
import { ChevronLeft } from "lucide-react";
import { Link } from "react-router-dom";
import type { RadioParticipant } from "@open8/types";
import { radioTransmitModeDescriptions } from "@open8/types";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  DepartmentPlate,
  EmptyState,
  cn
} from "@open8/ui";

import { useRadioTree } from "../../lib/radio";
import type { RadioChannelNode } from "../../lib/api";
import { useTalking, useVoice } from "./voice-context";
import { usePresence } from "./presence-context";
import { ParticipantAvatar, ParticipantTile } from "./participant";
import { MoveMemberDialog } from "./moderation/move-member-dialog";

/**
 * The main pane: one channel at a time, showing who is talking and everyone on it, plus
 * the single Join/Leave action. Browsing a channel is deliberately separate from being
 * connected to one, so a dispatcher can see who's on a net without dropping their own.
 */
export function ChannelStage({
  channel,
  onBack
}: {
  channel: RadioChannelNode | null;
  /** Returns to the channel list, where the two don't fit side by side. */
  onBack: () => void;
}) {
  const { voice, join, leave } = useVoice();
  const { byChannel, connected: presenceConnected } = usePresence();
  const talking = useTalking();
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

  const facts = [
    channel.userLimit != null
      ? `${participants.length} of ${channel.userLimit} people`
      : `${participants.length} ${participants.length === 1 ? "person" : "people"}`,
    channel.transmitMode === "single" ? radioTransmitModeDescriptions.single : null,
    cap.priority ? "You have priority" : null
  ].filter(Boolean);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-start gap-4 px-4 pb-4 pt-4 md:px-6 md:pt-6">
        <div className="min-w-0 flex-1">
          <Button variant="ghost" size="sm" className="-ml-2 mb-1 md:hidden" onClick={onBack}>
            <ChevronLeft aria-hidden />
            Channels
          </Button>
          <div className="flex items-center gap-3">
            <h1 className="truncate text-2xl font-bold leading-8">{channel.name}</h1>
            {channel.locked ? <Badge variant="neutral">Locked</Badge> : null}
          </div>
          {channel.description ? <p className="mt-1 text-sm">{channel.description}</p> : null}
          <p className="mt-1 text-sm text-muted-foreground">{facts.join(" · ")}</p>
        </div>

        <div className="shrink-0">
          {isConnected ? (
            <Button variant="outline" onClick={() => leave()} loading={isConnecting}>
              Leave channel
            </Button>
          ) : cap.canJoin && !cap.lockedOut ? (
            <Button onClick={() => join(channel.id, channel.name)}>
              {connectedElsewhere ? "Switch to this channel" : "Join channel"}
            </Button>
          ) : null}
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-6 md:px-6">
        {tree.viewer.mutedByStaff ? (
          <Alert variant="destructive">
            <AlertTitle>Staff muted you on the radio</AlertTitle>
            <AlertDescription>
              You can listen on any channel but not talk, until staff unmute you.
            </AlertDescription>
          </Alert>
        ) : null}

        {cap.lockedOut ? (
          <Alert>
            <AlertTitle>This channel is locked</AlertTitle>
            <AlertDescription>Only staff can join while it's locked.</AlertDescription>
          </Alert>
        ) : null}

        {!presenceConnected ? (
          <Alert variant="warning">
            <AlertTitle>Reconnecting</AlertTitle>
            <AlertDescription>
              The list of people may be out of date. Your voice connection isn't affected.
            </AlertDescription>
          </Alert>
        ) : null}

        {isConnected && !isConnecting ? (
          <OnAir participants={participants} talking={talking} />
        ) : null}

        {participants.length === 0 ? (
          <EmptyState
            title="Nobody on this channel"
            description={
              cap.canJoin ? "Join and you'll be the first." : "You don't have access to join it."
            }
          />
        ) : (
          <ul className="grid gap-2 lg:grid-cols-2 2xl:grid-cols-3">
            {participants.map((participant) => (
              <ParticipantTile
                key={participant.membershipId}
                participant={participant}
                isSpeaking={isConnected && talking.has(participant.membershipId)}
                isSelf={participant.membershipId === voice.selfMembershipId}
                canModerate={tree.viewer.canModerate}
                quality={isConnected ? voice.quality[participant.membershipId] : undefined}
                channels={tree.channels}
                onMove={() => setMoveTarget(participant)}
              />
            ))}
          </ul>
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
 * Who is talking right now, sized to be read from across the room. It keeps the same
 * height while the channel is quiet, so the list below doesn't jump on every key-up.
 */
function OnAir({
  participants,
  talking
}: {
  participants: RadioParticipant[];
  talking: ReadonlySet<string>;
}) {
  const { voice } = useVoice();
  const speakers = participants.filter((participant) => talking.has(participant.membershipId));

  return (
    <section
      aria-label="On air"
      className={cn(
        "flex min-h-32 flex-col justify-center rounded-lg px-4 py-4 md:px-6",
        voice.transmitting
          ? "bg-success text-success-foreground"
          : speakers.length > 0
            ? "bg-success/20 ring-2 ring-inset ring-success"
            : "bg-card"
      )}
    >
      {voice.transmitting ? (
        <>
          <p className="font-display text-4xl font-bold leading-tight">You're on air</p>
          {speakers.length > 1 ? (
            <p className="mt-1 text-sm font-medium">
              Also talking:{" "}
              {speakers
                .filter((speaker) => speaker.membershipId !== voice.selfMembershipId)
                .map((speaker) => speaker.callsign ?? speaker.name)
                .join(", ")}
            </p>
          ) : null}
        </>
      ) : speakers.length > 0 ? (
        <ul className="space-y-3">
          {speakers.map((speaker) => (
            <li key={speaker.membershipId} className="flex items-center gap-4">
              <ParticipantAvatar participant={speaker} isSpeaking size="xl" />
              <div className="min-w-0">
                <p className="truncate font-display text-4xl font-bold leading-tight text-success">
                  {speaker.callsign ?? speaker.name}
                </p>
                <p className="flex items-center gap-2 text-base">
                  {speaker.callsign ? <span className="truncate">{speaker.name}</span> : null}
                  {speaker.department ? <DepartmentPlate department={speaker.department} /> : null}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-lg text-muted-foreground">Nobody is talking</p>
      )}
      {voice.floorBlockedBy ? (
        <p className="mt-3 text-sm font-medium text-warning">
          Wait for {voice.floorBlockedBy} to finish, then press your key again.
        </p>
      ) : null}
    </section>
  );
}

/** Before a channel is picked: the default channel, then wherever people are. */
function NoChannelSelected() {
  const tree = useRadioTree().data;
  const { byChannel } = usePresence();
  const { voice } = useVoice();
  if (!tree) return null;

  const shown = tree.channels
    .map((channel) => ({ channel, people: byChannel.get(channel.id) ?? [] }))
    .filter((entry) => entry.people.length > 0 || entry.channel.isDefault)
    .sort(
      (a, b) =>
        Number(b.channel.isDefault) - Number(a.channel.isDefault) ||
        b.people.length - a.people.length
    );

  const total = shown.reduce((sum, entry) => sum + entry.people.length, 0);

  return (
    <div className="flex h-full flex-col justify-center px-6 py-10">
      <div className="mx-auto w-full max-w-md">
        <h1 className="text-2xl font-bold leading-8">
          {total === 0
            ? "Nobody is on the radio"
            : `${total} ${total === 1 ? "person" : "people"} on the radio`}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {voice.connectionState === "disconnected"
            ? "Pick a channel to see who's on it and join."
            : "Pick a channel to see who's on it."}
        </p>
        {shown.length > 0 ? (
          <ul className="mt-5 space-y-1">
            {shown.slice(0, 5).map(({ channel, people }) => (
              <li key={channel.id}>
                <ChannelLink channel={channel} count={people.length} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

function ChannelLink({ channel, count }: { channel: RadioChannelNode; count: number }) {
  return (
    <Link
      to={`/channels/${channel.slug}`}
      className="flex items-center gap-3 rounded-lg bg-card px-4 py-3 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="min-w-0 flex-1 truncate font-medium">{channel.name}</span>
      <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
        {count === 0 ? "Empty" : `${count} ${count === 1 ? "person" : "people"}`}
      </span>
    </Link>
  );
}
