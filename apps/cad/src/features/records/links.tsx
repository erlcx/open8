import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "@open8/ui";

import { canSeeBoard } from "../../lib/access";
import { canUseModule } from "../../lib/modules";
import { paths } from "../../lib/paths";
import { useCad } from "../shell/cad-context";

/** A name that opens what it names, or only the name for someone who may not open it. */
export function RecordLink({
  to,
  className,
  children
}: {
  to: string | null;
  className?: string;
  children: ReactNode;
}) {
  if (!to) return <span className={className}>{children}</span>;
  return (
    <Link
      to={to}
      className={cn(
        "rounded-sm underline decoration-muted-foreground/60 underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      {children}
    </Link>
  );
}

export function CharacterLink({ id, name }: { id: string; name: string }) {
  return (
    <RecordLink to={canUseModule(useCad(), "civilians") ? paths.character(id) : null} className="font-semibold">
      {name}
    </RecordLink>
  );
}

export function VehicleLink({ id, plate }: { id: string; plate: string }) {
  return (
    <RecordLink to={canUseModule(useCad(), "vehicles") ? paths.vehicle(id) : null} className="text-callsign">
      {plate}
    </RecordLink>
  );
}

export function CallLink({ callNumber, children }: { callNumber: number; children: ReactNode }) {
  return <RecordLink to={canSeeBoard(useCad()) ? paths.call(callNumber) : null}>{children}</RecordLink>;
}
