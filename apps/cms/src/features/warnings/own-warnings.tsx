import { Button, Card, CardTitle, DepartmentPlate, ErrorState, LoadingState } from "@open8/ui";
import { errorMessage } from "@open8/api-client";
import type { OwnWarning } from "@open8/types";

import { TextDialog } from "../../components/text-dialog";
import { useAppealWarning, useOwnWarnings } from "../../lib/warnings";
import { PointTotal, WarningText } from "./warning-parts";

/** The reader's own warnings, on "Your standing". Who gave them isn't something they're told. */
export function OwnWarnings() {
  const query = useOwnWarnings();

  if (query.isPending) return <LoadingState label="Loading your warnings…" />;
  if (query.isError) {
    return (
      <ErrorState
        title="Couldn't load your warnings"
        description={errorMessage(query.error)}
        onRetry={() => query.refetch()}
      />
    );
  }
  const counting = query.data.filter(({ state }) => state === "counts");

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 pb-3 pt-5">
        <CardTitle>Warnings</CardTitle>
        {counting.length > 0 ? (
          <PointTotal points={counting.reduce((sum, { points }) => sum + points, 0)} limit={null} />
        ) : null}
      </div>
      {query.data.length === 0 ? (
        <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground">You have no warnings.</p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {query.data.map((warning) => (
            <li key={warning.id} className="flex flex-col items-start justify-between gap-3 px-5 py-4 sm:flex-row">
              <div className="grid min-w-0 gap-1.5">
                {warning.department ? <DepartmentPlate department={warning.department} className="justify-self-start" /> : null}
                <WarningText warning={warning} />
              </div>
              {warning.state === "counts" && !warning.appeal ? <Appeal warning={warning} /> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Appeal({ warning }: { warning: OwnWarning }) {
  const appeal = useAppealWarning(warning.id);
  return (
    <TextDialog
      trigger={
        <Button size="sm" variant="secondary" className="shrink-0">
          Appeal
        </Button>
      }
      title="Appeal this warning"
      description="Say what staff should know. You can do this once for each warning, and they'll answer here."
      label="Your appeal"
      placeholder="My game froze and the car kept going. I can send the clip."
      maxLength={2000}
      required
      mutation={appeal}
      problem="Couldn't send your appeal"
      submit="Send appeal"
    />
  );
}
