import type { ReactNode } from "react";
import { EmptyState } from "@openten8/ui";

/**
 * The one section heading used across every CAD panel and detail float — the
 * level below a float's own `h2` title. Surfaces used to hand-roll this row six
 * different times; keeping it here means "Assigned units", "Flags" and "Your
 * tools" are the same size, weight and icon treatment everywhere.
 */
export function SectionHeading({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <h3 className="flex items-center gap-1.5 text-sm font-semibold tracking-snug">
      {icon ? <span className="text-muted-foreground [&_svg]:size-4">{icon}</span> : null}
      {children}
    </h3>
  );
}

/**
 * An `EmptyState` sized for a section *inside* a panel rather than a whole
 * panel. Same component, same copy rules — "there is nothing here" is an answer,
 * not a bare grey sentence — just without the full-page padding.
 */
export function SectionEmpty({
  icon,
  title,
  description,
  action
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <EmptyState
      icon={icon}
      title={title}
      description={description}
      action={action}
      className="gap-2 px-4 py-6 [&_p:first-of-type]:text-sm"
    />
  );
}

/** A whole-panel empty state, centred in the panel's scroll area. */
export function PanelEmpty({
  icon,
  title,
  description,
  action
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <EmptyState icon={icon} title={title} description={description} action={action} className="border-0" />
    </div>
  );
}
