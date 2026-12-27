import type { RadioChannelNode } from "./api";

/**
 * Which channel Radio joins by itself when it opens: the one in the address, else the one
 * they were on last, else the community's default. Someone who left stays off until they
 * pick a channel, unless they open a link to one.
 */
export function channelToOpen({
  channels,
  slug,
  lastChannelId,
  left
}: {
  channels: RadioChannelNode[];
  slug: string | undefined;
  lastChannelId: string | null;
  left: boolean;
}): RadioChannelNode | null {
  const open = channels.filter((channel) => channel.capability.canJoin);
  const linked = open.find((channel) => channel.slug === slug);
  if (linked) return linked;
  if (left) return null;
  return (
    open.find((channel) => channel.id === lastChannelId) ??
    open.find((channel) => channel.isDefault) ??
    null
  );
}

const LEFT_KEY = "open8.radio.left";

/** Kept per tab, so reloading doesn't undo a Leave but opening Radio tomorrow does. */
export function hasLeft(): boolean {
  try {
    return window.sessionStorage.getItem(LEFT_KEY) !== null;
  } catch {
    return false;
  }
}

export function setLeft(left: boolean) {
  try {
    if (left) window.sessionStorage.setItem(LEFT_KEY, "1");
    else window.sessionStorage.removeItem(LEFT_KEY);
  } catch {
    // No storage in this browser: a reload joins again.
  }
}
