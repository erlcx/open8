import { ImageOff } from "lucide-react";

import { cn, withImageSize } from "../lib/utils";

export interface EntityIconProps {
  /** Image URL; when absent, a universal "no image" placeholder is shown. */
  src?: string | null;
  alt?: string;
  className?: string;
}

/** Square icon for an entity (community, department, rank, …): its image or a placeholder. */
export function EntityIcon({ src, alt = "", className }: EntityIconProps) {
  if (src) {
    return (
      <img
        src={withImageSize(src, "sm")}
        alt={alt}
        className={cn("size-8 shrink-0 border border-border object-cover", className)}
      />
    );
  }

  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center border border-border bg-muted text-muted-foreground [&_svg]:size-4",
        className
      )}
      aria-hidden
    >
      <ImageOff />
    </span>
  );
}
