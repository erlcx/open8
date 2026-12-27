import { useMemo } from "react";
import { useToast } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { api } from "../../lib/api";
import { getDesktopBridge } from "../../lib/desktop";

/** Call for help, answer and clear. The bar changes when the server says so. */
export function usePanicActions() {
  const { toast } = useToast();
  return useMemo(() => {
    const run = (title: string, action: () => Promise<unknown>) =>
      void action().catch((err: unknown) => {
        const description = errorMessage(err);
        toast({ title, description, variant: "destructive" });
        // It may have been pressed in the small window, with this page out of sight.
        if (!document.hasFocus()) getDesktopBridge()?.notify?.({ title, body: description });
      });
    return {
      raise: () => run("Couldn't call for help", api.raisePanic),
      answer: (id: string) => run("Couldn't answer the panic", () => api.answerPanic(id)),
      clear: (id: string) => run("Couldn't clear the panic", () => api.clearPanic(id))
    };
  }, [toast]);
}
