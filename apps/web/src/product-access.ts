import { createApiClient, isForbidden, isNotFound } from "@open8/api-client";
import type { CommunityAccessMode, MemberStatus } from "@open8/types";
import { useQuery } from "@tanstack/react-query";

import { env } from "./env";

const api = createApiClient(env.apiUrl);

interface CommunityDetail {
  community: { cadEnabled: boolean; radioEnabled: boolean };
  viewer: { canAccessCad: boolean; canAccessRadio: boolean };
}

/** The slice of `GET /v1/community/public` the launcher needs. */
export type Outside =
  | { community: null; canSetUp: boolean }
  | {
      community: { accessMode: CommunityAccessMode };
      viewer: { membershipStatus: MemberStatus | null; hasPendingApplication: boolean };
    };

/** What a member can open, or how things stand for someone who isn't one. */
async function fetchProductAccess(): Promise<{ member: CommunityDetail } | { outside: Outside }> {
  try {
    const member = await api.request("/v1/community", { credentials: "include" });
    return { member: member as CommunityDetail };
  } catch (error) {
    if (!isNotFound(error) && !isForbidden(error)) throw error;
  }
  const outside = await api.request("/v1/community/public", { credentials: "include" });
  return { outside: outside as Outside };
}

export function useProductAccess() {
  return useQuery({
    queryKey: ["launcher", "product-access"],
    queryFn: fetchProductAccess,
    staleTime: 30_000,
    retry: 1
  });
}
