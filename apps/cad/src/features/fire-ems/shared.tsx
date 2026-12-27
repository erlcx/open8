import { cn } from "@open8/ui";

import { optionFill, useIncidentTypes } from "../../lib/cad-options";

/** An incident's type: the community's colour as a dot, and its name. */
export function IncidentType({ type }: { type: string }) {
  const { label, color } = useIncidentTypes().get(type);
  return (
    <span className="inline-flex shrink-0 items-center gap-2 text-sm">
      <span className={cn("size-2 rounded-full", optionFill[color])} aria-hidden />
      {label}
    </span>
  );
}

/** A report someone still has to finish. */
export function Draft() {
  return <span className="shrink-0 text-sm font-semibold text-warning">Draft</span>;
}
