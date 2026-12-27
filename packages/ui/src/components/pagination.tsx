import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "../lib/utils";
import { buttonVariants } from "./button";

/** Builds a page list with `"…"` gaps around the current page. */
export function getPaginationRange(page: number, pageCount: number, siblings = 1): (number | "ellipsis")[] {
  const total = Math.max(0, pageCount);
  if (total <= 1) return total === 1 ? [1] : [];
  const range: (number | "ellipsis")[] = [];
  const left = Math.max(2, page - siblings);
  const right = Math.min(total - 1, page + siblings);

  range.push(1);
  if (left > 2) range.push("ellipsis");
  for (let i = left; i <= right; i++) range.push(i);
  if (right < total - 1) range.push("ellipsis");
  if (total > 1) range.push(total);
  return range;
}

export interface PaginationProps extends Omit<React.ComponentPropsWithoutRef<"nav">, "onChange"> {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  siblings?: number;
}

/** Page navigation for tables and lists. 1-indexed. */
export function Pagination({ page, pageCount, onPageChange, siblings = 1, className, ...props }: PaginationProps) {
  const range = getPaginationRange(page, pageCount, siblings);
  if (range.length === 0) return null;

  const go = (next: number) => {
    const clamped = Math.min(pageCount, Math.max(1, next));
    if (clamped !== page) onPageChange(clamped);
  };

  return (
    <nav aria-label="Pagination" className={cn("flex items-center gap-1", className)} {...props}>
      <button
        type="button"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => go(page - 1)}
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "px-2")}
      >
        <ChevronLeft />
      </button>
      {range.map((item, i) =>
        item === "ellipsis" ? (
          <span key={`gap-${i}`} className="px-2 text-sm text-muted-foreground" aria-hidden>
            …
          </span>
        ) : (
          <button
            key={item}
            type="button"
            aria-label={`Page ${item}`}
            aria-current={item === page ? "page" : undefined}
            onClick={() => go(item)}
            className={cn(buttonVariants({ variant: item === page ? "secondary" : "ghost", size: "sm" }), "min-w-9")}
          >
            {item}
          </button>
        ),
      )}
      <button
        type="button"
        aria-label="Next page"
        disabled={page >= pageCount}
        onClick={() => go(page + 1)}
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "px-2")}
      >
        <ChevronRight />
      </button>
    </nav>
  );
}
