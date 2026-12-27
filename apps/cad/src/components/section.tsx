import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { cn, EmptyState } from "@open8/ui";

/** The heading of a section inside a panel or window, one level below its title. */
export function SectionHeading({ children }: { children: ReactNode }) {
  return <h3 className="text-sm font-bold">{children}</h3>;
}

/** "There is nothing here", as one line inside a section. */
export function SectionEmpty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

/** A whole-panel empty state, centred in the panel's scroll area. */
export function PanelEmpty({
  title,
  description,
  action
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <EmptyState title={title} description={description} action={action} />
    </div>
  );
}

/** Text that opens something: another record, a call, a person. */
export function TextLink({ className, ...props }: ComponentPropsWithoutRef<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "rounded text-left font-semibold underline decoration-muted-foreground/60 underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
      {...props}
    />
  );
}

/** The top of a window about one thing: what it is, and what can be done with it. */
export function DetailHeader({
  lead,
  title,
  meta,
  actions
}: {
  /** Sits before the title: a photo, a priority. */
  lead?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex items-start gap-3">
      {lead}
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-xl font-bold leading-7">{title}</h2>
        {meta ? <div className="text-sm text-muted-foreground">{meta}</div> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** Rows inside a window, separated by a hairline rather than boxed. */
export function RowList({ className, ...props }: ComponentPropsWithoutRef<"ul">) {
  return <ul className={cn("divide-y divide-border", className)} {...props} />;
}

/** One result in a panel's list. Opens what it names. */
export const PanelRow = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<"button">>(
  ({ className, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      className={cn(
        "flex w-full items-center gap-3 px-4 py-2 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent [[data-density=compact]_&]:py-1",
        className
      )}
      {...props}
    />
  )
);
PanelRow.displayName = "PanelRow";
