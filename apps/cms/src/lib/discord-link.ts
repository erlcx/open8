import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@open8/ui";

import { discordLinkUrl } from "./api";
import { invalidateCommunity } from "./query-keys";

/** Leave for Discord to link an account, and come back to this page. */
export function linkDiscord() {
  window.location.href = discordLinkUrl(window.location.href);
}

/** Says how linking went, on any page that offers {@link linkDiscord}. */
export function useDiscordLinkResult() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();

  useEffect(() => {
    const error = params.get("discordError");
    if (!error && !params.has("discordLinked")) return;
    if (error) {
      toast({
        title: "Couldn't link your Discord account",
        description:
          error === "already_linked"
            ? "That Discord account is already linked to someone else. Unlink it there first."
            : "Try again in a moment.",
        variant: "destructive"
      });
    } else {
      toast({ title: "Discord linked", variant: "success" });
    }
    void queryClient.invalidateQueries({ queryKey: ["auth", "session"] });
    void invalidateCommunity(queryClient);
    params.delete("discordLinked");
    params.delete("discordError");
    setParams(params, { replace: true });
  }, [params, setParams, toast, queryClient]);
}
