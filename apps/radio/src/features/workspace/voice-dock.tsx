import { useState } from "react";
import {
  AlertTriangle,
  Headphones,
  Mic,
  MicOff,
  PhoneOff,
  Settings,
  ShieldAlert,
  Volume2,
  VolumeX,
  Zap
} from "lucide-react";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  IconButton,
  Kbd,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn
} from "@openten8/ui";

import { CONNECTION_STATUS, statusDotClass } from "../../lib/connection-status";
import { useRadioSettings } from "../../lib/settings";
import { formatKeyCode } from "../../lib/keys";
import { useDesktopBridge } from "../../lib/desktop";
import { useVoice } from "./voice-context";
import { AudioSettingsDialog } from "./audio-settings-dialog";

/**
 * The sidebar footer: who you are on air, whether you're connected, and the controls
 * that matter while you're talking. It stays pinned under the channel list so the
 * transmit indicator is in the same place no matter what the main pane is showing.
 */
export function VoiceDock() {
  const { voice, engine, leave } = useVoice();
  const settings = useRadioSettings();
  const bridge = useDesktopBridge();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const connected = voice.connectionState !== "disconnected";
  const status = CONNECTION_STATUS[voice.connectionState];
  const pttLabel = formatKeyCode(settings.pttKey);
  const globalPtt = Boolean(bridge?.onPushToTalk);
  const identity = voice.identity;

  return (
    <>
      <div
        className={cn(
          "shrink-0 border-t bg-card/80 transition-colors",
          voice.transmitting ? "border-info" : "border-border"
        )}
      >
        {/* Transmit state — the widest, loudest thing in the dock while you're live. */}
        {connected ? (
          <TransmitBar
            transmitting={voice.transmitting}
            canSpeak={voice.canSpeak}
            mutedByStaff={voice.mutedByStaff}
            selfMuted={voice.muted}
            priority={voice.priority}
            pttLabel={globalPtt ? "your PTT key" : `“${pttLabel}”`}
          />
        ) : null}

        <div className="space-y-1.5 px-3 py-2">
          {voice.floorBlockedBy ? (
            <Banner tone="warn">Channel busy — {voice.floorBlockedBy} is talking.</Banner>
          ) : null}
          {voice.preemptedBy ? (
            <Banner tone="warn">{voice.preemptedBy} took the floor with priority.</Banner>
          ) : null}
          {voice.stuckPttWarning ? (
            <Banner tone="warn">
              Cut after 30 seconds. Release and press {globalPtt ? "your PTT key" : `“${pttLabel}”`}{" "}
              to talk again.
            </Banner>
          ) : null}
          {voice.connectionState === "device_missing" ? (
            <Banner tone="warn">
              No microphone found. You can hear others, but you can't transmit.
            </Banner>
          ) : null}
          {(voice.connectionState === "no_permission" ||
            voice.connectionState === "channel_locked") &&
          voice.error ? (
            <Banner tone="error">{voice.error}</Banner>
          ) : null}

          <div className="flex items-center gap-2">
            {/* Identity: the callsign you're transmitting under, resolved server-side. */}
            <Avatar size="sm" className="shrink-0 rounded-full">
              {identity?.avatarUrl ? <AvatarImage src={identity.avatarUrl} alt="" /> : null}
              <AvatarFallback className="rounded-full">
                {(identity?.name ?? "?").slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>

            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1 truncate text-sm font-medium">
                {identity?.callsign ? (
                  <span className="font-mono tabular-nums text-info">{identity.callsign}</span>
                ) : null}
                <span className="truncate">{identity?.name ?? "Not connected"}</span>
                {voice.priority ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Zap className="size-3 shrink-0 text-warning" aria-label="Priority speaker" />
                    </TooltipTrigger>
                    <TooltipContent>Priority speaker on this channel</TooltipContent>
                  </Tooltip>
                ) : null}
              </p>
              <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                <span
                  className={cn("size-1.5 shrink-0 rounded-full", statusDotClass(status.tone))}
                  aria-hidden
                />
                {connected && voice.activeChannelName ? (
                  <>
                    <span className="truncate">{voice.activeChannelName}</span>
                    <span aria-hidden>·</span>
                  </>
                ) : null}
                <span className="shrink-0">{status.label}</span>
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              {connected && voice.canSpeak ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <IconButton
                      variant={voice.muted ? "primary" : "ghost"}
                      size="sm"
                      label={voice.muted ? "Unmute" : "Mute"}
                      onClick={() => engine.toggleMute()}
                    >
                      {voice.muted ? <MicOff aria-hidden /> : <Mic aria-hidden />}
                    </IconButton>
                  </TooltipTrigger>
                  <TooltipContent>
                    {voice.muted ? "Unmute microphone" : "Mute microphone"}
                  </TooltipContent>
                </Tooltip>
              ) : null}

              {connected ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <IconButton
                      variant={voice.deafened ? "primary" : "ghost"}
                      size="sm"
                      label={voice.deafened ? "Undeafen" : "Deafen"}
                      onClick={() => engine.toggleDeafen()}
                    >
                      {voice.deafened ? <VolumeX aria-hidden /> : <Headphones aria-hidden />}
                    </IconButton>
                  </TooltipTrigger>
                  <TooltipContent>
                    {voice.deafened ? "Undeafen" : "Deafen (silence everyone)"}
                  </TooltipContent>
                </Tooltip>
              ) : null}

              <Tooltip>
                <TooltipTrigger asChild>
                  <IconButton
                    variant="ghost"
                    size="sm"
                    label="Audio settings"
                    onClick={() => setSettingsOpen(true)}
                  >
                    <Settings aria-hidden />
                  </IconButton>
                </TooltipTrigger>
                <TooltipContent>Audio settings</TooltipContent>
              </Tooltip>

              {connected ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      label="Leave channel"
                      className="text-destructive hover:bg-destructive/10"
                      onClick={() => leave()}
                    >
                      <PhoneOff aria-hidden />
                    </IconButton>
                  </TooltipTrigger>
                  <TooltipContent>Leave channel</TooltipContent>
                </Tooltip>
              ) : null}
            </div>
          </div>

          {!connected ? (
            <p className="text-xs text-muted-foreground">
              Pick a channel to join. Hold <Kbd>{pttLabel}</Kbd> to talk once you're on.
            </p>
          ) : null}
        </div>
      </div>

      <AudioSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </>
  );
}

/**
 * The single line that answers "am I being heard right now" — and, when the answer is
 * no, says which of the four reasons applies instead of a generic "listen only".
 */
function TransmitBar({
  transmitting,
  canSpeak,
  mutedByStaff,
  selfMuted,
  priority,
  pttLabel
}: {
  transmitting: boolean;
  canSpeak: boolean;
  mutedByStaff: boolean;
  selfMuted: boolean;
  priority: boolean;
  pttLabel: string;
}) {
  if (mutedByStaff) {
    return (
      <div className="flex items-center justify-center gap-2 bg-destructive/15 px-3 py-2 text-xs font-semibold text-destructive">
        <ShieldAlert className="size-3.5" aria-hidden />
        Muted by staff
      </div>
    );
  }
  if (!canSpeak) {
    return (
      <div className="flex items-center justify-center gap-2 bg-muted px-3 py-2 text-xs font-semibold text-muted-foreground">
        <Headphones className="size-3.5" aria-hidden />
        Listen only
      </div>
    );
  }
  if (selfMuted) {
    return (
      <div className="flex items-center justify-center gap-2 bg-muted px-3 py-2 text-xs font-semibold text-muted-foreground">
        <MicOff className="size-3.5" aria-hidden />
        Microphone muted
      </div>
    );
  }
  return (
    <div
      aria-live="polite"
      className={cn(
        "flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold transition-colors",
        transmitting ? "bg-info text-info-foreground" : "bg-muted text-muted-foreground"
      )}
    >
      {transmitting ? <Volume2 className="size-3.5" aria-hidden /> : <Mic className="size-3.5" aria-hidden />}
      {transmitting ? (
        <>
          On air
          {priority ? " · priority" : ""}
        </>
      ) : (
        <>Hold {pttLabel} to talk</>
      )}
    </div>
  );
}

function Banner({ tone, children }: { tone: "warn" | "error"; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "flex items-start gap-1.5 rounded-md px-2 py-1.5 text-xs",
        tone === "error" ? "bg-destructive/10 text-destructive" : "bg-warning/10 text-warning"
      )}
    >
      <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </div>
  );
}
