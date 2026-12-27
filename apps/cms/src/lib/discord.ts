import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  api,
  type CreateDiscordMappingsInput,
  type DiscordConnectionSettingsPatch
} from "./api";
import { invalidateCommunity } from "./query-keys";

const discordKeys = {
  all: () => ["community", "discord"] as const,
  connection: () => [...discordKeys.all(), "connection"] as const,
  roles: (connectionId: string) =>
    [...discordKeys.all(), "roles", connectionId] as const,
  channels: (connectionId: string) =>
    [...discordKeys.all(), "channels", connectionId] as const,
  events: () => [...discordKeys.all(), "events"] as const,
  mappings: () => [...discordKeys.all(), "mappings"] as const,
  member: (membershipId: string) =>
    [...discordKeys.all(), "member", membershipId] as const
};

export function useDiscord(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: discordKeys.connection(),
    queryFn: () => api.getDiscord(),
    enabled: options.enabled ?? true
  });
}

export function useDiscordConnectionRoles(
  connectionId: string | null,
  options: { enabled?: boolean } = {}
) {
  return useQuery({
    queryKey: discordKeys.roles(connectionId ?? ""),
    queryFn: () => api.getDiscordConnectionRoles(connectionId as string),
    enabled: Boolean(connectionId) && (options.enabled ?? true)
  });
}

export function useDiscordConnectionChannels(
  connectionId: string | null,
  options: { enabled?: boolean } = {}
) {
  return useQuery({
    queryKey: discordKeys.channels(connectionId ?? ""),
    queryFn: () => api.getDiscordConnectionChannels(connectionId as string),
    enabled: Boolean(connectionId) && (options.enabled ?? true)
  });
}

export function useDiscordEvents(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: discordKeys.events(),
    queryFn: () => api.listDiscordEvents(),
    enabled: options.enabled ?? true
  });
}

export function useDiscordMappings(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: discordKeys.mappings(),
    queryFn: () => api.listDiscordMappings(),
    enabled: options.enabled ?? true
  });
}

export function useDiscordMemberStates(membershipId: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: discordKeys.member(membershipId),
    queryFn: () => api.getDiscordMemberStates(membershipId),
    enabled: options.enabled ?? true
  });
}

/** Invalidate everything that reflects connection/mapping/sync state. */
function useInvalidateDiscord() {
  const queryClient = useQueryClient();
  return () => invalidateCommunity(queryClient);
}

export function useDisconnectDiscordConnection() {
  const invalidate = useInvalidateDiscord();
  return useMutation({
    mutationFn: (connectionId: string) => api.disconnectDiscordConnection(connectionId),
    onSuccess: invalidate
  });
}

export function useUpdateDiscordConnectionSettings() {
  const invalidate = useInvalidateDiscord();
  return useMutation({
    mutationFn: (input: { connectionId: string; settings: DiscordConnectionSettingsPatch }) =>
      api.updateDiscordConnectionSettings(input.connectionId, input.settings),
    onSuccess: invalidate
  });
}

/**
 * What syncing everyone would change right now. Never reused, because people act on it, and
 * outside the community scope so that confirming it doesn't work it out again.
 */
export function useDiscordSyncPreview() {
  return useQuery({
    queryKey: ["discord-sync-preview"],
    queryFn: () => api.previewDiscordSync(),
    gcTime: 0,
    retry: false
  });
}

export function useResyncDiscord() {
  const invalidate = useInvalidateDiscord();
  return useMutation({
    mutationFn: (mappingIds: string[]) => api.resyncDiscord(mappingIds),
    onSuccess: invalidate
  });
}

export function useCreateDiscordMappings() {
  const invalidate = useInvalidateDiscord();
  return useMutation({
    mutationFn: (input: CreateDiscordMappingsInput) =>
      api.createDiscordMappings(input),
    onSuccess: invalidate
  });
}

export function useDeleteDiscordMapping() {
  const invalidate = useInvalidateDiscord();
  return useMutation({
    mutationFn: (mappingId: string) => api.deleteDiscordMapping(mappingId),
    onSuccess: invalidate
  });
}

export function useResyncDiscordMember(membershipId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.resyncDiscordMember(membershipId),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
