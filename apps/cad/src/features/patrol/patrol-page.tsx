import { ErrorState, LoadingState } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { PanelEmpty } from "../../components/section";
import { canGoOnDuty } from "../../lib/access";
import { PanicBar } from "../duty/panic-bar";
import { useMyUnit } from "../duty/use-duty";
import { LookupPanel } from "../lookup/lookup-panel";
import { canLookUp, useLookup } from "../lookup/use-lookup";
import { useCad } from "../shell/cad-context";
import { CurrentCall } from "./current-call";
import { OffDuty, OnDuty } from "./my-unit";
import { OtherUnits, WaitingCalls } from "./waiting-calls";

/** An officer's own screen, made to sit beside the game. */
export function PatrolPage() {
  const access = useCad();
  const { units, unit } = useMyUnit();
  const lookup = useLookup();
  const looksUp = canLookUp(access);

  if (!canGoOnDuty(access)) {
    return (
      <PanelEmpty
        title="You can't go on duty"
        description="None of your ranks can. Ask staff to add it to one of them."
      />
    );
  }
  if (units.isPending) return <LoadingState label="Loading your unit…" />;
  if (units.isError && !units.data) {
    return (
      <ErrorState
        title="Couldn't load your unit"
        description={errorMessage(units.error)}
        onRetry={() => void units.refetch()}
      />
    );
  }

  return (
    <div className="flex h-full flex-col">
      <PanicBar hideOwn />
      <div
        className={
          looksUp
            ? "grid min-h-0 flex-1 content-start overflow-y-auto [grid-template-areas:'duty'_'lookup'_'waiting'] min-[900px]:grid-cols-2 min-[900px]:grid-rows-[auto_1fr] min-[900px]:content-stretch min-[900px]:[grid-template-areas:'duty_lookup'_'waiting_lookup']"
            : "mx-auto w-full max-w-2xl min-h-0 flex-1 overflow-y-auto"
        }
      >
        <div className="min-w-0 [grid-area:duty]">
          {unit ? (
            <>
              <OnDuty unit={unit} />
              <CurrentCall
                unit={unit}
                onLookUp={looksUp ? lookup.search : undefined}
              />
            </>
          ) : (
            <OffDuty />
          )}
        </div>
        {looksUp ? (
          <section
            aria-label="Look up"
            className="min-w-0 border-t border-border p-[18px] [grid-area:lookup] min-[900px]:border-l min-[900px]:border-t-0"
          >
            <LookupPanel lookup={lookup} />
          </section>
        ) : null}
        <div className="min-w-0 [grid-area:waiting]">
          {unit ? (
            <>
              <WaitingCalls unit={unit} />
              <OtherUnits unit={unit} />
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
