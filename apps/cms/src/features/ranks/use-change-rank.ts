import { useToast } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import type { ListedRank } from "../../lib/api";
import { useSetRank } from "../../lib/ranks";

type Held = { id: string; name: string } | null;

/**
 * Changing someone's rank happens at once, and the message that says so can undo it. `change`
 * answers whether it went through, after telling them if it didn't.
 */
export function useChangeRank(ranks: ListedRank[]) {
  const { toast } = useToast();
  const mutation = useSetRank();

  async function change(
    member: { id: string; name: string },
    from: Held,
    to: Held,
    undone = false
  ): Promise<boolean> {
    try {
      await mutation.mutateAsync({ membershipId: member.id, from: from?.id ?? null, to: to?.id ?? null });
      const canGoBack = !from || ranks.some((rank) => rank.id === from.id && rank.canGive);
      toast({
        title: to ? `${member.name} is now ${to.name}` : `${member.name} no longer has a rank`,
        variant: "success",
        duration: 8000,
        action:
          undone || !canGoBack
            ? undefined
            : { label: "Undo", onClick: () => void change(member, to, from, true) }
      });
      return true;
    } catch (error) {
      toast({ title: errorMessage(error), variant: "destructive" });
      return false;
    }
  }

  return { change, isPending: mutation.isPending };
}
