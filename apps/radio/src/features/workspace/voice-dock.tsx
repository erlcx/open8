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
  VolumeX
} from "lucide-react";
import {
  IconButton,
  Kbd,
  PersonAvatar,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn
} from "@open8/ui";

import { CONNECTION_STATUS, statusDotClass } from "../../lib/connection-status";
import { useRadioSettings } from "../../lib/settings";
import { formatKeyCode } from "../../lib/keys";
import { useVoice } from "./voice-context";
import { AudioSettingsDialog } from "./audio-settings-dialog";

/**
 * The sidebar footer: who you are on air, whether you're connected, and the controls
 * that matter while you're talking. It stays pinned under the channel list so the
 * transmit indicator is in the same place no matter what the main pane is showing.
 */
export function VoiceDock() {
  const { voice, engine, leave, globalPtt } = useVoice();
  const settings = useRadioSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);

  const connected = voice.connectionState !== "disconnected";
  const status = CONNECTION_STATUS[voice.connectionState];
  const pttLabel = formatKeyCode(settings.pttKey);
  const identity = voice.identity;

  return (
    <>
      <div className="shrink-0 bg-popover">
        {/* Transmit state — the widest, loudest thing in the dock while you're live. */}
        {identity ? (
          <TransmitBar
            transmitting={voice.transmitting}
            canSpeak={voice.canSpeak}
            mutedByStaff={voice.mutedByStaff}
            selfMuted={voice.muted}
            priority={voice.priority}
            pttLabel={globalPtt ? "your PTT key" : `“${pttLabel}”`}
          />
        ) : null}

        <div className="space-y-1.5 px-4 py-3">
          {voice.floorBlockedBy ? (
            <Banner tone="warn">{voice.floorBlockedBy} is talking. Wait for them to finish.</Banner>
          ) : null}
          {voice.preemptedBy ? (
            <Banner tone="warn">{voice.preemptedBy} has priority and cut in.</Banner>
          ) : null}
          {voice.stuckPttWarning ? (
            <Banner tone="warn">
              You were cut off after 30 seconds. Let go and press {globalPtt ? "your PTT key" : `“${pttLabel}”`}{" "}
              to talk again.
            </Banner>
          ) : null}
          {voice.connectionState === "device_missing" ? (
            <Banner tone="warn">
              No microphone found. You can listen but not talk.
            </Banner>
          ) : null}
          {voice.error ? <Banner tone="error">{voice.error}</Banner> : null}

          <div className="flex items-center gap-3">
            {/* The callsign you're heard under, resolved server-side. */}
            {identity ? <PersonAvatar name={identity.name} src={identity.avatarUrl} size="md" /> : null}

            <div className="min-w-0 flex-1 text-sm">
              {identity ? (
                <>
                  <p className="truncate font-semibold">{identity.callsign ?? identity.name}</p>
                  <p className="truncate text-[13px] text-muted-foreground">
                    {connected && !status.problem ? voice.activeChannelName : status.label}
                  </p>
                </>
              ) : (
                <p className="text-muted-foreground">{status.label}</p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              {connected && voice.canSpeak ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <IconButton
                      variant={voice.muted ? "secondary" : "ghost"}
                      size="sm"
                      label={voice.muted ? "Unmute" : "Mute"}
                      onClick={() => engine.toggleMute()}
                    >
                      {voice.muted ? (
                        <MicOff className="text-destructive" aria-hidden />
                      ) : (
                        <Mic aria-hidden />
                      )}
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
                      variant={voice.deafened ? "secondary" : "ghost"}
                      size="sm"
                      label={voice.deafened ? "Undeafen" : "Deafen"}
                      onClick={() => engine.toggleDeafen()}
                    >
                      {voice.deafened ? (
                        <VolumeX className="text-destructive" aria-hidden />
                      ) : (
                        <Headphones aria-hidden />
                      )}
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
            <p className="text-[13px] text-muted-foreground">
              Join a channel, then hold <Kbd>{pttLabel}</Kbd> to talk.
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
      <div className="flex items-center justify-center gap-2 bg-destructive-solid/40 px-4 py-2.5 text-sm font-semibold">
        <ShieldAlert className="size-4" aria-hidden />
        Muted by staff
      </div>
    );
  }
  if (!canSpeak) {
    return (
      <div className="flex items-center justify-center gap-2 bg-secondary px-4 py-2.5 text-sm font-semibold text-muted-foreground">
        <Headphones className="size-4" aria-hidden />
        Listen only
      </div>
    );
  }
  if (selfMuted) {
    return (
      <div className="flex items-center justify-center gap-2 bg-secondary px-4 py-2.5 text-sm font-semibold text-muted-foreground">
        <MicOff className="size-4" aria-hidden />
        Microphone muted
      </div>
    );
  }
  return (
    <div
      aria-live="polite"
      className={cn(
        "flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold",
        transmitting ? "bg-success text-success-foreground" : "bg-secondary"
      )}
    >
      {transmitting ? <Volume2 className="size-4" aria-hidden /> : null}
      {transmitting ? (
        <>On air{priority ? ", with priority" : ""}</>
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
        "flex items-start gap-2 text-[13px]",
        tone === "error" ? "text-destructive" : "text-warning"
      )}
    >
      <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </div>
  );
}
