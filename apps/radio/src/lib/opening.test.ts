import { describe, expect, it } from "vitest";

import type { RadioChannelNode } from "./api";
import { channelToOpen } from "./opening";

const channel = (id: string, given: { isDefault?: boolean; canJoin?: boolean } = {}) =>
  ({
    id,
    slug: id,
    isDefault: given.isDefault ?? false,
    capability: { canJoin: given.canJoin ?? true }
  }) as RadioChannelNode;

const channels = [channel("main", { isDefault: true }), channel("tac"), channel("command", { canJoin: false })];
const open = (given: Partial<Parameters<typeof channelToOpen>[0]>) =>
  channelToOpen({ channels, slug: undefined, lastChannelId: null, left: false, ...given })?.id ?? null;

describe("the channel Radio opens on", () => {
  it("is the default one the first time", () => {
    expect(open({})).toBe("main");
  });

  it("is the last one they were on after that", () => {
    expect(open({ lastChannelId: "tac" })).toBe("tac");
  });

  it("is the default again when the last one is gone or closed to them", () => {
    expect(open({ lastChannelId: "deleted" })).toBe("main");
    expect(open({ lastChannelId: "command" })).toBe("main");
  });

  it("is none after leaving, unless they open a link to one", () => {
    expect(open({ left: true, lastChannelId: "tac" })).toBeNull();
    expect(open({ left: true, slug: "tac" })).toBe("tac");
  });

  it("is none when there's nothing they may join", () => {
    expect(open({ channels: [channel("command", { isDefault: true, canJoin: false })] })).toBeNull();
  });
});
