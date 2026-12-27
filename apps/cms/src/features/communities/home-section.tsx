import type { ReactNode } from "react";
import { Link } from "react-router-dom";

/** A heading on Home, with its content under it. */
export function Section({
  title,
  action,
  children
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex min-h-6 items-center justify-between gap-4">
        <h2 className="text-[17px] font-semibold leading-6">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SeeAll({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="shrink-0 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </Link>
  );
}
