import * as React from "react";

import { cn } from "../lib/utils";

export interface TableProps extends React.ComponentPropsWithoutRef<"table"> {
  /**
   * Whether the table supplies its own horizontal scroll container. On by default,
   * which is right for a page-level table.
   *
   * Pass `false` when the caller already owns the scrollport — a dense board inside
   * a scrolling panel, say. The wrapper would otherwise become the nearest scroll
   * ancestor, and a `sticky` header inside it would stick to a div that never
   * scrolls vertically, so the header would scroll away with the rows.
   */
  scroll?: boolean;
}

/** Scroll wrapper + table. Compose with the header/row/cell parts below. */
export const Table = React.forwardRef<HTMLTableElement, TableProps>(
  ({ className, scroll = true, ...props }, ref) => {
    const table = (
      <table ref={ref} className={cn("w-full caption-bottom text-sm", className)} {...props} />
    );
    if (!scroll) return table;
    return <div className="relative w-full overflow-x-auto scrollbar-thin">{table}</div>;
  },
);
Table.displayName = "Table";

export const TableHeader = React.forwardRef<HTMLTableSectionElement, React.ComponentPropsWithoutRef<"thead">>(
  ({ className, ...props }, ref) => (
    <thead ref={ref} className={cn("[&_tr]:border-b [&_tr]:border-border", className)} {...props} />
  ),
);
TableHeader.displayName = "TableHeader";

export const TableBody = React.forwardRef<HTMLTableSectionElement, React.ComponentPropsWithoutRef<"tbody">>(
  ({ className, ...props }, ref) => (
    <tbody ref={ref} className={cn("[&_tr:last-child]:border-0", className)} {...props} />
  ),
);
TableBody.displayName = "TableBody";

export const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.ComponentPropsWithoutRef<"tr"> & { interactive?: boolean }
>(({ className, interactive = false, ...props }, ref) => (
  <tr
    ref={ref}
    className={cn(
      "border-b border-border transition-colors data-[state=selected]:bg-accent",
      interactive && "cursor-pointer hover:bg-accent/40",
      className,
    )}
    {...props}
  />
));
TableRow.displayName = "TableRow";

export const TableHead = React.forwardRef<HTMLTableCellElement, React.ComponentPropsWithoutRef<"th">>(
  ({ className, ...props }, ref) => (
    <th
      ref={ref}
      className={cn(
        "text-label h-10 px-3 text-left first:pl-5 last:pr-5 align-middle [&:has([role=checkbox])]:w-px",
        className,
      )}
      {...props}
    />
  ),
);
TableHead.displayName = "TableHead";

export const TableCell = React.forwardRef<HTMLTableCellElement, React.ComponentPropsWithoutRef<"td">>(
  ({ className, ...props }, ref) => (
    <td ref={ref} className={cn("px-3 py-2 align-middle first:pl-5 last:pr-5", className)} {...props} />
  ),
);
TableCell.displayName = "TableCell";

export const TableCaption = React.forwardRef<HTMLTableCaptionElement, React.ComponentPropsWithoutRef<"caption">>(
  ({ className, ...props }, ref) => (
    <caption ref={ref} className={cn("mt-3 text-xs text-muted-foreground", className)} {...props} />
  ),
);
TableCaption.displayName = "TableCaption";
