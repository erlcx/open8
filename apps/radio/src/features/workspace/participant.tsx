import { useEffect, useState } from "react";
import { Mic, MicOff, MoreVertical, SignalLow, SignalZero, Volume2, Zap } from "lucide-react";
import type { RadioParticipant } from "@openten8/types";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Badge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  useToast
} from "@openten8/ui";
import { errorMessage } from "@openten8/api-client";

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

/** "just now" / "12m" / "1h 05m" — how long they've been on this channel. */
function formatOnChannel(joinedAt: string, now: number): string | null {
  const started = Date.parse(joinedAt);
  if (Number.isNaN(started)) return null;
  const seconds = Math.max(0, Math.floor((now - started) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** Initials fallback for a member with no profile image. */
function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * A member's face with their live state drawn around it: a ring while they're
 * speaking, a badge when staff have muted them or they're listen-only, and a bolt
 * when they hold priority. The ring is the same in the sidebar and on the stage so
 * "who is talking" reads identically wherever you're looking.
 */
export function ParticipantAvatar({
  participant,
  isSpeaking,
  size = "md"
}: {
  participant: RadioParticipant;
  isSpeaking: boolean;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const silenced = participant.mutedByStaff || !participant.canSpeak;
  return (
    <span className="relative inline-flex shrink-0">
      <Avatar
        size={size}
        className={cn(
          "rounded-full ring-2 transition-[box-shadow,--tw-ring-color] duration-150",
          isSpeaking ? "ring-info" : "ring-transparent",
          silenced && "opacity-70"
        )}
      >
        {participant.avatarUrl ? (
          <AvatarImage src={participant.avatarUrl} alt="" />
        ) : null}
        <AvatarFallback className="rounded-full">{initialsFor(participant.name)}</AvatarFallback>
      </Avatar>
      {isSpeaking ? (
        <span
          className="pointer-events-none absolute -inset-0.5 rounded-full ring-2 ring-info/40"
          aria-hidden
        />
      ) : null}
      {participant.mutedByStaff ? (
        <span className="absolute -bottom-0.5 -right-0.5 flex size-3.5 items-center justify-center rounded-full bg-destructive text-destructive-foreground ring-2 ring-card">
          <MicOff className="size-2" aria-hidden />
        </span>
      ) : participant.priority ? (
        <span className="absolute -bottom-0.5 -right-0.5 flex size-3.5 items-center justify-center rounded-full bg-warning text-warning-foreground ring-2 ring-card">
          <Zap className="size-2" aria-hidden />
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
    <li className="group flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-accent/60">
      <ParticipantAvatar participant={participant} isSpeaking={isSpeaking} size="sm" />
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-sm transition-colors",
          isSpeaking ? "font-medium text-foreground" : "text-muted-foreground"
        )}
      >
        {participant.callsign ? (
          <span className="font-medium tabular-nums text-foreground/80">{participant.callsign} </span>
        ) : null}
        {participant.name}
        {isSelf ? <span className="ml-1 text-xs text-muted-foreground">(you)</span> : null}
      </span>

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

/** A full participant card for the active channel's stage. */
export function ParticipantTile(props: ParticipantViewProps) {
  const { participant, isSpeaking, isSelf, quality } = props;
  const reason = silencedReason(participant);
  const onChannel = formatOnChannel(participant.joinedAt, useNow(30_000));

  return (
    <div
      className={cn(
        "relative flex items-center gap-3 rounded-lg border bg-card p-3 transition-colors",
        isSpeaking ? "border-info/70 bg-info/5" : "border-border"
      )}
    >
      <ParticipantAvatar participant={participant} isSpeaking={isSpeaking} size="lg" />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {participant.callsign ? (
            <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-info">
              {participant.callsign}
            </span>
          ) : null}
          <span className="truncate text-sm font-medium">{participant.name}</span>
          {isSelf ? <span className="shrink-0 text-xs text-muted-foreground">(you)</span> : null}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
          {participant.departmentLabel ? (
            <span className="truncate text-xs text-muted-foreground">{participant.departmentLabel}</span>
          ) : null}
          {onChannel ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="shrink-0 cursor-help text-xs tabular-nums text-muted-foreground">
                  {onChannel === "just now" ? "just joined" : onChannel}
                </span>
              </TooltipTrigger>
              <TooltipContent>Time on this channel</TooltipContent>
            </Tooltip>
          ) : null}
          {participant.priority ? (
            <Badge variant="warning" className="gap-1">
              <Zap className="size-3" aria-hidden />
              Priority
            </Badge>
          ) : null}
          {reason ? (
            <Badge variant={participant.mutedByStaff ? "destructive" : "outline"} className="gap-1">
              <MicOff className="size-3" aria-hidden />
              {reason}
            </Badge>
          ) : null}
          {quality ? <QualityIcon quality={quality} /> : null}
        </div>
      </div>

      <ParticipantMenu {...props} />
    </div>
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
