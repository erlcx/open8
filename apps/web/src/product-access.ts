import { useQuery } from "@tanstack/react-query";

import { env } from "./env";

interface CommunityDetail {
  community: { cadEnabled: boolean; radioEnabled: boolean };
  viewer: { canAccessCad: boolean; canAccessRadio: boolean };
}

async function fetchProductAccess() {
  const response = await fetch(`${env.apiUrl}/v1/community`, {
    credentials: "include"
  });

  // Not a member yet, or suspended or banned. The CMS explains which and what to do.
  if (response.status === 404 || response.status === 403) {
    return {
      isMember: false,
      cadEnabled: true,
      radioEnabled: true,
      canAccessCad: false,
      canAccessRadio: false
    };
  }
  if (!response.ok) {
    throw new Error(`Product access request failed with status ${response.status}`);
  }

  const { community, viewer } = (await response.json()) as CommunityDetail;
  return {
    isMember: true,
    cadEnabled: community.cadEnabled,
    radioEnabled: community.radioEnabled,
    canAccessCad: viewer.canAccessCad,
    canAccessRadio: viewer.canAccessRadio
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
