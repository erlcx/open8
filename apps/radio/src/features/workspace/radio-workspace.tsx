import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { cn } from "@open8/ui";

import { RadioTopBar } from "../../components/radio-top-bar";
import { CONNECTION_STATUS, statusDotClass } from "../../lib/connection-status";
import { useRadioTree } from "../../lib/radio";
import type { RadioChannelNode } from "../../lib/api";
import { VoiceProvider, useVoice } from "./voice-context";
import { PresenceProvider } from "./presence-context";
import { ChannelTree } from "./channel-tree";
import { ChannelStage } from "./channel-stage";
import { VoiceDock } from "./voice-dock";
import { DesktopIntegration } from "./desktop-bridge";

/**
 * The persistent Radio workspace: a channel sidebar that owns
 * navigation, a stage showing the selected channel, and the voice dock pinned under
 * the sidebar. The voice connection lives in the VoiceProvider here and survives tree
 * refetches and channel browsing, so nothing but Join/Leave ever drops the call.
 */
export function RadioWorkspace() {
  return (
    <VoiceProvider>
      <PresenceProvider>
        <DesktopIntegration />
        <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
          <RadioTopBar statusSlot={<ConnectionStatusStrip />} />
          <WorkspaceBody />
        </div>
      </PresenceProvider>
    </VoiceProvider>
  );
}

function WorkspaceBody() {
  const { channelSlug } = useParams<{ channelSlug?: string }>();
  const navigate = useNavigate();
  const { voice, engine } = useVoice();
  const tree = useRadioTree().data;
  // On a narrow window the list and the channel take turns.
  const [listOpen, setListOpen] = useState(!channelSlug);

  // The URL is the source of truth for which channel is on the stage, so a channel is
  // linkable and Back works. Falling back to the live connection means reopening the
  // app on `/` lands you on the net you're actually on.
  const selected = useMemo<RadioChannelNode | null>(() => {
    if (!tree) return null;
    if (channelSlug) {
      return tree.channels.find((channel) => channel.slug === channelSlug) ?? null;
    }
    if (voice.activeChannelId) {
      return tree.channels.find((channel) => channel.id === voice.activeChannelId) ?? null;
    }
    return null;
  }, [tree, channelSlug, voice.activeChannelId]);

  // Joining from anywhere (the sidebar's double-click, a staff move) should move the
  // stage with you once, and leave you free to browse other channels afterwards.
  const followed = useRef<string | null>(null);
  useEffect(() => {
    if (!tree || voice.activeChannelId === followed.current) return;
    followed.current = voice.activeChannelId;
    const active = tree.channels.find((channel) => channel.id === voice.activeChannelId);
    if (!active) return;
    navigate(`/channels/${active.slug}`, { replace: true });
    setListOpen(false);
  }, [tree, voice.activeChannelId, navigate]);

  useEffect(() => {
    const active = tree?.channels.find((channel) => channel.id === voice.activeChannelId);
    if (active) engine.updateChannel(active);
  }, [tree, voice.activeChannelId, engine]);

  // A renamed channel has a new slug, and a deleted one (or one we lost access to)
  // shouldn't strand the URL.
  const shownId = useRef<string | null>(null);
  useEffect(() => {
    if (!tree || !channelSlug) return;
    if (selected) {
      shownId.current = selected.id;
      return;
    }
    const renamed = tree.channels.find((channel) => channel.id === shownId.current);
    navigate(renamed ? `/channels/${renamed.slug}` : "/", { replace: true });
  }, [tree, channelSlug, selected, navigate]);

  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] md:grid-cols-[20rem_minmax(0,1fr)]">
      <aside className={cn("min-h-0 bg-card md:block", !listOpen && "hidden")}>
        <ChannelTree
          selectedChannelId={selected?.id ?? null}
          onSelectChannel={(channel) => {
            navigate(`/channels/${channel.slug}`);
            setListOpen(false);
          }}
        />
      </aside>
      <main
        className={cn("min-h-0 min-w-0 overflow-hidden md:row-span-2 md:block", listOpen && "hidden")}
      >
        <ChannelStage channel={selected} onBack={() => setListOpen(true)} />
      </main>
      <VoiceDock />
    </div>
  );
}

/** What's wrong with the voice connection, in the top bar. Nothing while it's fine. */
function ConnectionStatusStrip() {
  const { voice } = useVoice();
  const status = CONNECTION_STATUS[voice.connectionState];
  if (!status.problem) return null;
  return (
    <span className="hidden items-center gap-2 text-sm sm:flex" role="status">
      <span className={`size-2 rounded-full ${statusDotClass(status.tone)}`} aria-hidden />
      {status.label}
    </span>
  );
}
