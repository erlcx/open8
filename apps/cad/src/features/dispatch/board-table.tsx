import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn, Table, TableBody, TableCell, TableRow } from "@open8/ui";

/**
 * The table the calls board, the units board and the 911 tray share. The columns explain
 * themselves, so their names are only there for screen readers. Columns marked with
 * {@link WIDE_CELL} drop out when the panel is narrow.
 */
export function BoardTable({ columns, children }: { columns: string[]; children: ReactNode }) {
  return (
    <div className="[container-type:inline-size]">
      <Table scroll={false}>
        <thead className="sr-only">
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  );
}

export const WIDE_CELL = "hidden [@container(min-width:28rem)]:table-cell";

/** "Waiting 4", above the rows it counts. */
export function BoardGroup({ label, count }: { label: string; count: ReactNode }) {
  return (
    <tr>
      <th colSpan={99} scope="colgroup" className="px-4 pb-1 pt-3 text-left text-label">
        {label} {count}
      </th>
    </tr>
  );
}

export function BoardRow({ className, ...props }: ComponentPropsWithoutRef<typeof TableRow>) {
  return (
    <TableRow
      className={cn("border-0 outline-none focus-visible:bg-accent", className)}
      {...props}
    />
  );
}

/** Sized to its content. Give the one that should take the rest `w-full max-w-0`. */
export function BoardCell({ className, ...props }: ComponentPropsWithoutRef<"td">) {
  return (
    <TableCell
      className={cn("w-px whitespace-nowrap px-1.5 py-1.5 [[data-density=compact]_&]:py-0.5 first:pl-4 last:pr-4", className)}
      {...props}
    />
  );
}
