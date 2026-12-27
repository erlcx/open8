import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn, Table, TableCell, TableHead, TableHeader, TableRow } from "@openten8/ui";

/**
 * The dense dispatch-board table shell, shared by the calls board, the units
 * board and the 911 tray — which each used to hand-roll the same sticky header
 * row with the same class string.
 *
 * Entirely the shared `@openten8/ui` table parts, so compact density and the cell
 * rhythm come from the design system. `scroll={false}` leaves the scrollport to the
 * surrounding panel, which is what lets the sticky header these boards depend on
 * actually stick.
 */
export function BoardTable({ children }: { children: ReactNode }) {
  return <Table scroll={false}>{children}</Table>;
}

/** Sticky header row for a board table. */
export function BoardHeader({ children }: { children: ReactNode }) {
  return (
    <TableHeader className="sticky top-0 z-10">
      <TableRow className="bg-muted/90 backdrop-blur hover:bg-muted/90">{children}</TableRow>
    </TableHeader>
  );
}

export function BoardHead({ className, ...props }: ComponentPropsWithoutRef<"th">) {
  return <TableHead className={cn("h-8 px-2 text-[11px]", className)} {...props} />;
}

export function BoardCell({ className, ...props }: ComponentPropsWithoutRef<"td">) {
  return <TableCell className={cn("px-2 py-1.5", className)} {...props} />;
}
