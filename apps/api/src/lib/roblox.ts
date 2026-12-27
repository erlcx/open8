/**
 * Resolve a Roblox user's headshot thumbnail URL. Roblox renders these lazily —
 * a brand-new or recently-changed avatar comes back `Pending`, which is a "try
 * again shortly", not a failure of the id.
 */
export async function lookupRobloxHeadshot(
  userId: string,
  size: "150x150" | "420x420" = "420x420"
): Promise<{ ok: true; url: string } | { ok: false; reason: "pending" | "not_found" | "unavailable" }> {
  const query = new URLSearchParams({
    userIds: userId,
    size,
    format: "Png",
    isCircular: "false"
  });
  try {
    const response = await fetch(
      `https://thumbnails.roblox.com/v1/users/avatar-headshot?${query}`,
      { headers: { accept: "application/json" }, signal: AbortSignal.timeout(5000) }
    );
    if (!response.ok) {
      return { ok: false, reason: "unavailable" };
    }
    const body = (await response.json()) as {
      data?: { state?: unknown; imageUrl?: unknown }[];
    };
    const entry = Array.isArray(body.data) ? body.data[0] : undefined;
    if (!entry) {
      return { ok: false, reason: "not_found" };
    }
    if (entry.state === "Pending" || entry.state === "Blocked") {
      return { ok: false, reason: entry.state === "Pending" ? "pending" : "not_found" };
    }
    if (typeof entry.imageUrl !== "string" || !entry.imageUrl) {
      return { ok: false, reason: "unavailable" };
    }
    return { ok: true, url: entry.imageUrl };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

export type RobloxUserLookup =
  | { ok: true; username: string }
  | { ok: false; reason: "not_found" | "unavailable" };

/**
 * Resolve a Roblox username from a user id via the public users API (no key
 * required). "unavailable" means Roblox couldn't be reached — callers should
 * treat the username as unknown rather than the id as invalid.
 */
export async function lookupRobloxUser(userId: string): Promise<RobloxUserLookup> {
  try {
    const response = await fetch(`https://users.roblox.com/v1/users/${encodeURIComponent(userId)}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000)
    });
    if (response.status === 404) {
      return { ok: false, reason: "not_found" };
    }
    if (!response.ok) {
      return { ok: false, reason: "unavailable" };
    }
    const body = (await response.json()) as { name?: unknown };
    if (typeof body.name !== "string" || !body.name) {
      return { ok: false, reason: "unavailable" };
    }
    return { ok: true, username: body.name };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/** The Roblox accounts behind up to 100 usernames, or null when Roblox can't be reached. */
export async function lookupRobloxIds(usernames: string[]) {
  try {
    const response = await fetch("https://users.roblox.com/v1/usernames/users", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ usernames, excludeBannedUsers: false }),
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) return null;
    const { data } = (await response.json()) as {
      data: { requestedUsername: string; id: number; name: string }[];
    };
    return data.map((user) => ({
      requested: user.requestedUsername,
      id: String(user.id),
      name: user.name
    }));
  } catch {
    return null;
  }
}
