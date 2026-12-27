import { useEffect, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";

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
  const { voice } = useVoice();
  const tree = useRadioTree().data;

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

  // Joining from anywhere (the sidebar's double-click, the desktop tray) should move
  // the stage with you rather than leaving it on whatever you were browsing.
  useEffect(() => {
    if (!tree || !voice.activeChannelId) return;
    const active = tree.channels.find((channel) => channel.id === voice.activeChannelId);
    if (active && active.slug !== channelSlug) {
      navigate(`/channels/${active.slug}`, { replace: true });
    }
  }, [tree, voice.activeChannelId, channelSlug, navigate]);

  // A channel that was deleted (or that we lost access to) shouldn't strand the URL.
  useEffect(() => {
    if (!tree || !channelSlug) return;
    if (!tree.channels.some((channel) => channel.slug === channelSlug)) {
      navigate("/", { replace: true });
    }
  }, [tree, channelSlug, navigate]);

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-72 shrink-0 flex-col border-r border-border bg-card/40">
        <div className="min-h-0 flex-1">
          <ChannelTree
            selectedChannelId={selected?.id ?? null}
            onSelectChannel={(channel) => navigate(`/channels/${channel.slug}`)}
          />
        </div>
        <VoiceDock />
      </aside>
      <main className="min-w-0 flex-1 overflow-hidden">
        <ChannelStage channel={selected} />
      </main>
    </div>
  );
}

/** Compact connection/transmit status in the top bar (always-honest). */
function ConnectionStatusStrip() {
  const { voice } = useVoice();

  if (voice.connectionState === "disconnected") {
    return null;
  }
  const status = CONNECTION_STATUS[voice.connectionState];
  return (
    <div className="hidden items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs sm:flex">
      <span className={`size-2 rounded-full ${statusDotClass(status.tone)}`} aria-hidden />
      <span className="font-medium">{status.label}</span>
      {voice.activeChannelName ? (
        <span className="max-w-[10rem] truncate text-muted-foreground">
          {voice.activeChannelName}
        </span>
      ) : null}
    </div>
  );
}
