import { textOn } from "../lib/accent";
import { cn, withImageSize } from "../lib/utils";
import { Avatar, AvatarFallback, AvatarImage, type AvatarProps } from "./avatar";

/** "Rosa Lindgren" → "RL", "DiegoPetrov" → "DP", "kai" → "K". */
export function initials(name: string) {
  const words = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return picked.map((word) => [...word][0].toUpperCase()).join("");
}

/** Someone's picture, or their initials. */
export function PersonAvatar({
  name,
  src,
  ...props
}: { name: string; src?: string | null } & Omit<AvatarProps, "children">) {
  return (
    <Avatar {...props}>
      {src ? <AvatarImage src={src} alt="" /> : null}
      <AvatarFallback aria-hidden>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

/** What a department is recognised by. Every API response that names one has these. */
export interface DepartmentIdentity {
  name: string;
  shortName: string | null;
  color: string;
}

/** A department's short name on its colour, like the lettering on its vehicles. */
export function DepartmentPlate({
  department: { name, shortName, color },
  className
}: {
  department: DepartmentIdentity;
  className?: string;
}) {
  return (
    <span
      title={name}
      className={cn(
        "inline-block max-w-32 shrink-0 truncate rounded px-[7px] py-px align-middle font-display text-xs font-bold leading-[18px]",
        className
      )}
      style={{ backgroundColor: color, color: textOn(color) }}
    >
      {shortName || name}
    </span>
  );
}

const crestSizes = {
  sm: "size-5 rounded-sm text-[9px]",
  md: "size-8 rounded text-[11px]",
  lg: "size-14 rounded-lg text-base"
};

/** A department's badge, or its short name in the same space. */
export function DepartmentCrest({
  department: { name, shortName, color, iconUrl },
  size = "md"
}: {
  department: DepartmentIdentity & { iconUrl: string | null };
  size?: keyof typeof crestSizes;
}) {
  const box = cn("shrink-0 overflow-hidden", crestSizes[size]);
  if (iconUrl) {
    return <img src={withImageSize(iconUrl, "sm")} alt="" className={cn(box, "object-cover")} />;
  }
  const label = shortName || initials(name);
  return (
    <span
      aria-hidden
      className={cn(box, "inline-flex items-center justify-center font-display font-bold")}
      style={{ backgroundColor: color, color: textOn(color) }}
    >
      {size === "sm" || label.length > 4 ? label.slice(0, size === "sm" ? 2 : 4) : label}
    </span>
  );
}

/**
 * A rank's insignia. Ranks without one leave the space empty, so names in a list still
 * line up: being a cadet is not an error.
 */
export function RankInsignia({ src, className }: { src: string | null | undefined; className?: string }) {
  if (!src) return <span aria-hidden className={cn("inline-block size-6 shrink-0", className)} />;
  return (
    <img src={withImageSize(src, "sm")} alt="" className={cn("size-6 shrink-0 object-contain", className)} />
  );
}

/** The community's logo, or its initial on its colour. */
export function CommunityCrest({
  name,
  logoUrl,
  className
}: {
  name: string;
  logoUrl: string | null | undefined;
  className?: string;
}) {
  const box = "size-7 shrink-0 rounded-md";
  if (logoUrl) {
    return <img src={withImageSize(logoUrl, "sm")} alt="" className={cn(box, "object-cover", className)} />;
  }
  return (
    <span
      aria-hidden
      className={cn(
        box,
        "inline-flex items-center justify-center bg-primary font-display text-sm font-extrabold text-primary-foreground",
        className
      )}
    >
      {initials(name).slice(0, 1)}
    </span>
  );
}
