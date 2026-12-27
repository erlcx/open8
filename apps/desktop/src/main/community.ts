import { net } from "electron";

import type { ShellCommunity } from "../shared/contract";
import { servers } from "./servers";
import { sessionCookieHeader } from "./session";

/**
 * What this member can open, for the titlebar. The request runs in the main process with the
 * community's session cookie attached, since the chrome renderer never talks
 * to the API directly.
 *
 * Every failure comes back as null: the titlebar just locks nothing, and the product
 * view underneath already says whether that's a lost connection or an account that
 * isn't a member.
 */
export async function fetchCommunity(): Promise<ShellCommunity | null> {
  const server = servers().active();
  const cookie = server && (await sessionCookieHeader(server));
  if (!cookie) return null;

  try {
    const response = await net.fetch(`${server.apiUrl}/v1/community`, {
      headers: { cookie }
    });
    if (!response.ok) return null;
    const { community, viewer } = (await response.json()) as {
      community: { cadEnabled: boolean; radioEnabled: boolean };
      viewer: { canAccessCad: boolean; canAccessRadio: boolean };
    };
    return {
      cadEnabled: community.cadEnabled,
      radioEnabled: community.radioEnabled,
      canAccessCad: viewer.canAccessCad,
      canAccessRadio: viewer.canAccessRadio
    };
  } catch {
    return null;
  }
}
