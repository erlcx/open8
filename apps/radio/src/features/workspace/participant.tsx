import { useEffect, useState } from "react";
import { Mic, MicOff, MoreVertical, SignalLow, SignalZero, Volume2 } from "lucide-react";
import type { RadioParticipant } from "@open8/types";
import {
  Badge,
  DepartmentPlate,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  PersonAvatar,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { Slider } from "../../components/slider";
import { useRadioActions } from "../../lib/actions";
import { setPerUserVolume, useRadioSettings } from "../../lib/settings";
import type { RadioChannelNode } from "../../lib/api";
import type { VoiceQuality } from "../../lib/voice/voice-engine";

/** Everything a participant surface needs to render one person consistently. */
export interface ParticipantViewProps {
  participant: RadioParticipant;
  isSpeaking: boolean;
  isSelf: boolean;
  /** Whether the viewer holds `radio.members.moderate` (self included). */
  canModerate: boolean;
  /** Live connection quality, when the viewer shares a channel with them. */
  quality?: VoiceQuality;
  channels: RadioChannelNode[];
  onMove: () => void;
}

/**
 * A coarse ticking clock for "on channel for 12m". One shared interval per mounted
 * tile at 30s is plenty — nobody reads a radio roster to the second.
 */
function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** "Just joined" / "12m" / "1h 05m" — how long they've been on this channel. */
function formatOnChannel(joinedAt: string, now: number): string | null {
  const started = Date.parse(joinedAt);
  if (Number.isNaN(started)) return null;
  const seconds = Math.max(0, Math.floor((now - started) / 1000));
  if (seconds < 60) return "Just joined";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** A member's face, ringed while they talk, with a mark when staff muted them. */
export function ParticipantAvatar({
  participant,
  isSpeaking,
  size = "md"
}: {
  participant: RadioParticipant;
  isSpeaking: boolean;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  return (
    <span className="relative inline-flex shrink-0">
      <PersonAvatar
        name={participant.name}
        src={participant.avatarUrl}
        size={size}
        className={cn(isSpeaking && "ring-2 ring-success")}
      />
      {participant.mutedByStaff ? (
        <span className="absolute -bottom-0.5 -right-0.5 flex size-3.5 items-center justify-center rounded-full bg-destructive-solid text-destructive-foreground ring-2 ring-card">
          <MicOff className="size-2" aria-hidden />
        </span>
      ) : null}
    </span>
  );
}

/** Why this member can't be heard, in words, or null when they can speak. */
function silencedReason(participant: RadioParticipant): string | null {
  if (participant.mutedByStaff) return "Muted by staff";
  if (!participant.canSpeak) return "Listen only";
  return null;
}

const QUALITY_LABEL: Record<VoiceQuality, string> = {
  excellent: "Strong connection",
  good: "Good connection",
  poor: "Poor connection",
  lost: "Connection lost",
  unknown: "Connection unknown"
};

/** Signal bars for a participant's live connection quality (hidden when it's fine). */
function QualityIcon({ quality }: { quality: VoiceQuality }) {
  if (quality === "excellent" || quality === "good" || quality === "unknown") return null;
  const Icon = quality === "lost" ? SignalZero : SignalLow;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Icon
          className={cn("size-3.5 shrink-0", quality === "lost" ? "text-destructive" : "text-warning")}
          aria-label={QUALITY_LABEL[quality]}
        />
      </TooltipTrigger>
      <TooltipContent>{QUALITY_LABEL[quality]}</TooltipContent>
    </Tooltip>
  );
}

/** A compact participant line for the channel sidebar. */
export function ParticipantRow(props: ParticipantViewProps) {
  const { participant, isSpeaking, isSelf, quality } = props;
  const reason = silencedReason(participant);

  return (
    <li
      className={cn(
        "group flex min-h-9 items-center gap-2 rounded pl-2 pr-1 text-sm",
        isSpeaking ? "bg-success/20" : "hover:bg-accent/60"
      )}
    >
      <ParticipantAvatar participant={participant} isSpeaking={isSpeaking} size="sm" />
      {participant.callsign ? (
        <span className={cn("text-callsign shrink-0", isSpeaking && "text-success")}>
          {participant.callsign}
        </span>
      ) : null}
      <span
        className={cn(
          "min-w-0 flex-1 truncate",
          !isSpeaking && participant.callsign && "text-muted-foreground"
        )}
      >
        {participant.name}
        {isSelf ? <span className="text-muted-foreground"> (you)</span> : null}
      </span>

      {isSpeaking ? <Volume2 className="size-4 shrink-0 text-success" aria-label="Talking" /> : null}
      {quality ? <QualityIcon quality={quality} /> : null}

      {reason ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <MicOff
              className={cn(
                "size-3.5 shrink-0",
                participant.mutedByStaff ? "text-destructive" : "text-muted-foreground"
              )}
              aria-label={reason}
            />
          </TooltipTrigger>
          <TooltipContent>{reason}</TooltipContent>
        </Tooltip>
      ) : null}

      <ParticipantMenu {...props} compact />
    </li>
  );
}

/** One person on the channel that's open. */
export function ParticipantTile(props: ParticipantViewProps) {
  const { participant, isSpeaking, isSelf, quality } = props;
  const reason = silencedReason(participant);
  const onChannel = formatOnChannel(participant.joinedAt, useNow(30_000));

  return (
    <li
      className={cn(
        "flex min-h-16 items-center gap-3 rounded-lg py-2.5 pl-4 pr-3",
        isSpeaking ? "bg-success/20 ring-2 ring-inset ring-success" : "bg-card"
      )}
    >
      <ParticipantAvatar participant={participant} isSpeaking={isSpeaking} size="lg" />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {participant.callsign ? (
            <span className="text-callsign shrink-0 text-base leading-6">{participant.callsign}</span>
          ) : null}
          {participant.department ? <DepartmentPlate department={participant.department} /> : null}
          {quality ? <QualityIcon quality={quality} /> : null}
        </div>
        <p className="truncate text-sm">
          {participant.name}
          {isSelf ? <span className="text-muted-foreground"> (you)</span> : null}
        </p>
      </div>

      {reason ? (
        <Badge variant={participant.mutedByStaff ? "destructive" : "neutral"}>{reason}</Badge>
      ) : participant.priority ? (
        <Badge variant="neutral">Priority</Badge>
      ) : null}
      {isSpeaking ? (
        <span className="shrink-0 text-sm font-semibold text-success">Talking</span>
      ) : onChannel ? (
        <span
          className="shrink-0 text-[13px] tabular-nums text-muted-foreground"
          title="Time on this channel"
        >
          {onChannel}
        </span>
      ) : null}

      <ParticipantMenu {...props} />
    </li>
  );
}

/**
 * The per-participant controls: local volume for anyone else, plus moderation for a
 * viewer who holds `radio.members.moderate` — including on themselves, so a muted
 * moderator has a way back on air instead of being locked out of their own callsign.
 */
function ParticipantMenu({
  participant,
  isSelf,
  canModerate,
  channels,
  onMove,
  compact
}: ParticipantViewProps & { compact?: boolean }) {
  const actions = useRadioActions();
  const { toast } = useToast();

  async function run(action: () => Promise<unknown>, success: string) {
    try {
      await action();
      toast({ title: success, variant: "success" });
    } catch (err) {
      toast({ title: "Action failed", description: errorMessage(err), variant: "destructive" });
    }
  }

  const showVolume = !isSelf;
  if (!showVolume && !canModerate) return null;

  return (
    <div
      className={cn(
        "flex shrink-0 items-center gap-0.5",
        compact && "opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100"
      )}
    >
      {showVolume ? <PerUserVolume participant={participant} /> : null}

      {canModerate ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton variant="ghost" size="sm" label={`Moderate ${participant.displayName}`}>
              <MoreVertical aria-hidden />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[12rem]">
            <DropdownMenuLabel className="truncate">{participant.displayName}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {!isSelf && channels.length > 1 ? (
              <DropdownMenuItem onSelect={onMove}>Move to channel…</DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              onSelect={() =>
                run(
                  () =>
                    actions.muteMember(
                      participant.membershipId,
                      participant.channelId,
                      !participant.mutedByStaff
                    ),
                  participant.mutedByStaff
                    ? `Unmuted ${participant.displayName}`
                    : `Muted ${participant.displayName}`
                )
              }
            >
              {participant.mutedByStaff ? (
                <>
                  <Mic aria-hidden />
                  Unmute on radio
                </>
              ) : (
                <>
                  <MicOff aria-hidden />
                  Mute on radio
                </>
              )}
            </DropdownMenuItem>
            {isSelf ? null : (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  destructive
                  onSelect={() =>
                    run(
                      () => actions.disconnectMember(participant.membershipId, participant.channelId),
                      `Disconnected ${participant.displayName}`
                    )
                  }
                >
                  Disconnect
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}

/** Per-listener volume for one remote participant, persisted locally. */
function PerUserVolume({ participant }: { participant: RadioParticipant }) {
  const settings = useRadioSettings();
  const volume = settings.perUserVolume[participant.membershipId] ?? 1;
  const muted = volume === 0;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton
          variant="ghost"
          size="sm"
          label={`Volume for ${participant.displayName}`}
          className={cn(muted && "text-destructive")}
        >
          <Volume2 aria-hidden />
        </IconButton>
      </PopoverTrigger>
      <PopoverContent className="w-56 space-y-2">
        <Slider
          label={`Volume for ${participant.name}`}
          valueLabel={`${Math.round(volume * 100)}%`}
          value={volume}
          onChange={(next) => setPerUserVolume(participant.membershipId, next)}
        />
        <p className="text-xs text-muted-foreground">Only affects what you hear.</p>
      </PopoverContent>
    </Popover>
  );
}
