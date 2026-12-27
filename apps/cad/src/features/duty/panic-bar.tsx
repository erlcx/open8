import { useMutation } from "@tanstack/react-query";
import { Button, useToast } from "@open8/ui";
import { errorMessage } from "@open8/api-client";
import type { PanicAlert } from "@open8/types";

import { canRunBoard } from "../../lib/access";
import { api } from "../../lib/api";
import { usePanics } from "../../lib/query";
import { Elapsed } from "../dispatch/shared";
import { useCad } from "../shell/cad-context";

/** Everyone calling for help, in red, until whoever runs the board clears it. */
export function PanicBar({ hideOwn = false }: { hideOwn?: boolean }) {
  const access = useCad();
  const panics = usePanics().filter(
    (panic) => !hideOwn || panic.membershipId !== access.membershipId
  );
  if (panics.length === 0) return null;

  return (
    <ul role="alert" className="shrink-0 divide-y divide-background/40">
      {panics.map((panic) => (
        <PanicRow
          key={panic.id}
          panic={panic}
          canAnswer={canRunBoard(access)}
          canClear={canRunBoard(access) || panic.membershipId === access.membershipId}
        />
      ))}
    </ul>
  );
}

function PanicRow({
  panic,
  canAnswer,
  canClear
}: {
  panic: PanicAlert;
  canAnswer: boolean;
  canClear: boolean;
}) {
  const { answer, clear } = usePanicActions();
  const onRed = "bg-background/30 text-foreground hover:bg-background/50";

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-destructive-solid px-4 py-2 text-destructive-foreground">
      <p className="min-w-0 flex-1 basis-52">
        <span className="font-bold">
          Panic: {panic.callsign ? <span className="text-callsign">{panic.callsign} </span> : null}
          {panic.name}
        </span>{" "}
        <Elapsed since={panic.raisedAt} />
        <span className="block text-[13px] leading-[18px]">
          {[
            panic.channelName ? `On ${panic.channelName}` : null,
            panic.acknowledgedAt ? `${panic.acknowledgedByName ?? "Dispatch"} has it` : "Nobody has answered yet"
          ]
            .filter(Boolean)
            .join(". ")}
        </span>
      </p>
      <div className="flex shrink-0 gap-2">
        {canAnswer && !panic.acknowledgedAt ? (
          <Button size="sm" className={onRed} loading={answer.isPending} onClick={() => answer.mutate(panic.id)}>
            Answer
          </Button>
        ) : null}
        {canClear ? (
          <Button size="sm" className={onRed} loading={clear.isPending} onClick={() => clear.mutate(panic.id)}>
            Clear
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** Answer or end someone's panic. The board's own update shows the result. */
export function usePanicActions() {
  const { toast } = useToast();
  const onError = (error: unknown) => toast({ title: errorMessage(error), variant: "destructive" });
  return {
    answer: useMutation({ mutationFn: (id: string) => api.acknowledgePanic(id), onError }),
    clear: useMutation({ mutationFn: (id: string) => api.clearPanic(id), onError })
  };
}
