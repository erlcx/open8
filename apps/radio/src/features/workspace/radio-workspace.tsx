import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Button, cn } from "@open8/ui";

import { RadioTopBar } from "../../components/radio-top-bar";
import { channelToOpen, whatTheyLeft } from "../../lib/opening";
import { useRadioTree } from "../../lib/radio";
import { getSettings } from "../../lib/settings";
import { ChannelList } from "./channel-list";
import { CompactRadio } from "./compact-radio";
import { DesktopIntegration } from "./desktop-bridge";
import { PanicAlarm, PanicBars } from "./panic-bar";
import { PresenceProvider } from "./presence-context";
import { TalkPanel } from "./talk-panel";
import { TalkProvider, useTalk } from "./talk-context";
import { VoiceProvider, useVoice } from "./voice-context";

/**
 * A window this small, in a corner beside the game, only has room for who's talking. One
 * without any size isn't small: the desktop app is showing something else.
 */
const COMPACT = "(min-width: 1px) and (max-width: 480px) and (max-height: 360px)";

/**
 * Radio: the channels on the left and the one they're on beside it. The voice connection
 * lives in the VoiceProvider here, so no change of layout ever drops the call.
 */
export function RadioWorkspace() {
  return (
    <VoiceProvider>
      <PresenceProvider>
        <TalkProvider>
          <DesktopIntegration />
          <PanicAlarm />
          <Layout />
        </TalkProvider>
      </PresenceProvider>
    </VoiceProvider>
  );
}

function Layout() {
  useOpening();
  const compact = useMediaQuery(COMPACT);
  const { voice } = useVoice();
  const { view } = useTalk();
  // On a narrow window the list and the channel take turns.
  const [asked, setAsked] = useState(false);
  const nothingToShow = view.state === "off" && voice.error === null && voice.listening.length === 0;
  const listOpen = asked || nothingToShow;
  const listHeader = (
    <div className="flex shrink-0 items-center justify-between px-3 pt-2 md:hidden">
      <h1 className="px-3 text-sm font-semibold">Channels</h1>
      <Button variant="ghost" size="sm" onClick={() => setAsked(false)}>
        Back
      </Button>
    </div>
  );

  if (compact) {
    return (
      <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
        {asked ? (
          <>
            {listHeader}
            <ChannelList onPicked={() => setAsked(false)} />
          </>
        ) : (
          <CompactRadio onShowChannels={() => setAsked(true)} />
        )}
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <RadioTopBar />
      <PanicBars />
      <div className="min-h-0 flex-1 md:grid md:grid-cols-[17.5rem_minmax(0,1fr)]">
        <aside
          className={cn("h-full min-h-0 flex-col bg-card md:flex", listOpen ? "flex" : "hidden")}
        >
          {asked && !nothingToShow ? listHeader : null}
          <ChannelList onPicked={() => setAsked(false)} />
        </aside>
        <main className={cn("h-full min-h-0 min-w-0 md:block", listOpen && "hidden")}>
          <TalkPanel onShowChannels={() => setAsked(true)} />
        </main>
      </div>
    </div>
  );
}

/** Joins a channel when Radio opens, and keeps the address on the one they're on. */
function useOpening() {
  const { channelSlug } = useParams<{ channelSlug?: string }>();
  const navigate = useNavigate();
  const { voice, join, resumeListening, engine } = useVoice();
  const tree = useRadioTree().data;
  const linked = useRef(channelSlug);
  const opened = useRef(false);

  useEffect(() => {
    if (!tree || opened.current) return;
    // A tick later, so it survives React mounting everything twice in development.
    const timer = setTimeout(() => {
      opened.current = true;
      const channel = channelToOpen({
        channels: tree.channels,
        slug: linked.current,
        lastChannelId: getSettings().lastChannelId,
        left: whatTheyLeft() !== null
      });
      if (channel && engine.getSnapshot().activeChannelId === null) join(channel);
      else if (whatTheyLeft() !== "everything") resumeListening();
    });
    return () => clearTimeout(timer);
  }, [tree, join, resumeListening, engine]);

  useEffect(() => {
    if (tree) engine.updateChannels(tree.channels);
  }, [tree, voice.activeChannelId, engine]);

  const active = tree?.channels.find((channel) => channel.id === voice.activeChannelId);
  // Replaced, never pushed: Back should leave Radio, not hop between channels.
  const path = active ? `/channels/${active.slug}` : "/";
  useEffect(() => {
    void navigate(path, { replace: true });
  }, [path, navigate]);
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", listener);
      return () => list.removeEventListener("change", listener);
    },
    () => window.matchMedia(query).matches,
    () => false
  );
}
