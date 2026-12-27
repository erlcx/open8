import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import { api, type AccessRuleInput, type ChannelInput } from "./api";
import { radioKeys } from "./radio";

/**
 * Channel/category management + moderation actions. Every mutation round-trips the
 * permission-checked API and then invalidates the community query scope, which holds
 * the radio tree.
 */
export function useRadioActions() {
  const queryClient = useQueryClient();

  const invalidate = useCallback(
    () => queryClient.invalidateQueries({ queryKey: radioKeys.scope }),
    [queryClient]
  );

  return useMemo(
    () => ({
      invalidate,

      // categories
      createCategory: async (name: string) => {
        const category = await api.createCategory({ name });
        await invalidate();
        return category;
      },
      renameCategory: async (categoryId: string, name: string) => {
        const category = await api.updateCategory(categoryId, { name });
        await invalidate();
        return category;
      },
      deleteCategory: async (categoryId: string) => {
        await api.deleteCategory(categoryId);
        await invalidate();
      },

      // channels
      createChannel: async (input: ChannelInput) => {
        const channel = await api.createChannel(input);
        await invalidate();
        return channel;
      },
      updateChannel: async (channelId: string, input: ChannelInput) => {
        const channel = await api.updateChannel(channelId, input);
        await invalidate();
        return channel;
      },
      moveChannel: async (channelId: string, input: { categoryId?: string | null; position?: number }) => {
        const channel = await api.moveChannel(channelId, input);
        await invalidate();
        return channel;
      },
      setLocked: async (channelId: string, locked: boolean) => {
        const channel = locked
          ? await api.lockChannel(channelId)
          : await api.unlockChannel(channelId);
        await invalidate();
        return channel;
      },
      deleteChannel: async (channelId: string) => {
        await api.deleteChannel(channelId);
        await invalidate();
      },
      setAccessRules: async (channelId: string, rules: AccessRuleInput[]) => {
        const saved = await api.setAccessRules(channelId, rules);
        await invalidate();
        return saved;
      },

      // moderation
      moveMember: async (membershipId: string, fromChannelId: string, toChannelId: string) => {
        await api.moveMember(membershipId, { fromChannelId, toChannelId });
        await invalidate();
      },
      muteMember: async (membershipId: string, channelId: string | null, muted: boolean) => {
        await api.muteMember(membershipId, { channelId, muted });
        // The mute is persisted, so the tree's `viewer.mutedByStaff` moves with it.
        await invalidate();
      },
      disconnectMember: async (membershipId: string, channelId: string) => {
        await api.disconnectMember(membershipId, { channelId });
        await invalidate();
      }
    }),
    [invalidate]
  );
}
