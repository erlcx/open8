import { createApiClient, isForbidden, isNotFound } from "@open8/api-client";
import type { MemberStatus } from "@open8/types";
import { useQuery } from "@tanstack/react-query";

import { env } from "./env";

const api = createApiClient(env.apiUrl);

interface CommunityDetail {
  community: { cadEnabled: boolean; radioEnabled: boolean };
  viewer: { canAccessCad: boolean; canAccessRadio: boolean };
}

async function fetchProductAccess() {
  try {
    const { community, viewer } = (await api.request("/v1/community", {
      credentials: "include"
    })) as CommunityDetail;
    return {
      isMember: true,
      membershipStatus: "active" as MemberStatus | null,
      cadEnabled: community.cadEnabled,
      radioEnabled: community.radioEnabled,
      canAccessCad: viewer.canAccessCad,
      canAccessRadio: viewer.canAccessRadio
    };
  } catch (error) {
    if (!isNotFound(error) && !isForbidden(error)) throw error;
  }

  const { viewer } = (await api.request("/v1/community/public", { credentials: "include" })) as {
    viewer?: { membershipStatus: MemberStatus | null };
  };
  return {
    isMember: false,
    membershipStatus: viewer?.membershipStatus ?? null,
    cadEnabled: true,
    radioEnabled: true,
    canAccessCad: false,
    canAccessRadio: false
  };
}

export function useProductAccess() {
  return useQuery({
    queryKey: ["launcher", "product-access"],
    queryFn: fetchProductAccess,
    staleTime: 30_000,
    retry: 1
  });
}
