import { MoreVertical } from "lucide-react";
import type { RadioParticipant } from "@open8/types";
import {
  Button,
  IconButton,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  cn,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { Slider } from "../../components/slider";
import { useRadioActions } from "../../lib/actions";
import { setPerUserVolume, useRadioSettings } from "../../lib/settings";
import type { VoiceQuality } from "../../lib/voice/voice-engine";

interface ParticipantProps {
  participant: RadioParticipant;
  isTalking: boolean;
  isSelf: boolean;
  /** Whether the viewer holds `radio.members.moderate` (self included). */
  canModerate: boolean;
  /** Live connection quality, when the viewer shares a channel with them. */
  quality?: VoiceQuality;
  /** Null when there's no other channel to move them to. */
  onMove: (() => void) | null;
}

/** One person under their channel, there or only listening, with a word only when something is unusual. */
export function ParticipantRow(props: ParticipantProps) {
  const { participant, isTalking, isSelf, canModerate, quality } = props;
  const { listening } = participant;
  const hasMenu = listening ? canModerate && !isSelf : canModerate || !isSelf;
  let note: string | null = null;
  if (!listening) {
    if (isTalking) note = "Talking";
    else if (participant.mutedByStaff) note = "Muted";
    else if (!participant.canSpeak) note = "Listen only";
    else if (quality === "poor" || quality === "lost") note = "Bad connection";
  }

  return (
    <li className="group/row flex min-h-8 items-center gap-2 pl-6 pr-1 text-[13px]">
      {participant.callsign ? (
        <span className="text-callsign shrink-0">{participant.callsign}</span>
      ) : null}
      <span className={cn("min-w-0 flex-1 truncate", participant.callsign && "text-muted-foreground")}>
        {isSelf ? "You" : participant.name}
      </span>
      {note ? (
        <span className={cn("shrink-0", isTalking ? "font-semibold text-success" : "text-muted-foreground")}>
          {note}
        </span>
      ) : null}
      {hasMenu ? <ParticipantMenu {...props} /> : <span className="w-7" />}
    </li>
  );
}

/**
 * Volume for anyone else, plus moderation for whoever may. Moderators get it on themselves
 * too, so one who is muted can get back on air.
 */
function ParticipantMenu({ participant, isSelf, canModerate, onMove }: ParticipantProps) {
  const actions = useRadioActions();
  const { toast } = useToast();
  const settings = useRadioSettings();
  const volume = settings.perUserVolume[participant.membershipId] ?? 1;
  const { membershipId, channelId, displayName, mutedByStaff } = participant;

  async function run(title: string, action: () => Promise<unknown>) {
    try {
      await action();
    } catch (err) {
      toast({ title, description: errorMessage(err), variant: "destructive" });
    }
  }

  const item = "w-full justify-start px-2 text-foreground";
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton variant="ghost" size="sm" label={`Options for ${displayName}`} className="size-7 shrink-0 opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100">
          <MoreVertical aria-hidden />
        </IconButton>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-3">
        <p className="mb-2 truncate text-sm font-semibold">{displayName}</p>
        {isSelf || participant.listening ? null : (
          <Slider
            label="Volume for you"
            valueLabel={`${Math.round(volume * 100)}%`}
            value={volume}
            onChange={(next) => setPerUserVolume(membershipId, next)}
          />
        )}
        {canModerate ? (
          <div className="-mx-2 mt-2">
            {onMove && !isSelf && !participant.listening ? (
              <PopoverClose asChild>
                <Button variant="ghost" size="sm" className={item} onClick={onMove}>
                  Move to another channel
                </Button>
              </PopoverClose>
            ) : null}
            {participant.listening ? null : (
              <PopoverClose asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className={item}
                  onClick={() =>
                    void run(mutedByStaff ? "Couldn't unmute them" : "Couldn't mute them", () =>
                      actions.muteMember(membershipId, channelId, !mutedByStaff)
                    )
                  }
                >
                  {mutedByStaff ? "Unmute on the radio" : "Mute on the radio"}
                </Button>
              </PopoverClose>
            )}
            {isSelf ? null : (
              <PopoverClose asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn(item, "text-destructive hover:text-destructive")}
                  onClick={() =>
                    void run("Couldn't disconnect them", () =>
                      actions.disconnectMember(membershipId, channelId)
                    )
                  }
                >
                  Disconnect
                </Button>
              </PopoverClose>
            )}
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
