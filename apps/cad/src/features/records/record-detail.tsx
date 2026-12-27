import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { BackLink } from "@open8/app-shell";
import { EmptyState, ErrorState, Forbidden, LoadingState, PageHeader } from "@open8/ui";
import { errorMessage, isForbidden, isNotFound } from "@open8/api-client";

/** The way back to the list, with the search and filters it was left with. */
function BackToList({ to, children }: { to: string; children: ReactNode }) {
  const from = (useLocation().state as { list?: string } | null)?.list;
  return <BackLink to={from?.split("?")[0] === to ? from : to}>{children}</BackLink>;
}

/** The page of one record, or why it can't be shown. */
export function RecordDetail<T>({
  list,
  query,
  noun,
  children
}: {
  /** The list it belongs to. */
  list: { path: string; label: string };
  query: { data: T | undefined; error: unknown; refetch: () => unknown };
  /** What it is, as in "this vehicle". */
  noun: string;
  children: (data: T, back: ReactNode) => ReactNode;
}) {
  const back = <BackToList to={list.path}>{list.label}</BackToList>;
  // What was on screen stays there if a refresh fails, unless it's gone or off limits.
  if (query.data !== undefined && !isNotFound(query.error) && !isForbidden(query.error)) {
    return children(query.data, back);
  }
  return (
    <>
      {back}
      {!query.error ? (
        <LoadingState />
      ) : isNotFound(query.error) ? (
        <EmptyState
          title={`This ${noun} doesn't exist`}
          description="It may have been deleted, or the link is wrong."
        />
      ) : isForbidden(query.error) ? (
        <Forbidden description={`Your ranks don't let you see this ${noun}. Ask staff if you need to.`} />
      ) : (
        <ErrorState description={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      )}
    </>
  );
}

/** Title and actions, then anything dangerous, then the rest. */
export function DetailLayout({
  back,
  icon,
  title,
  description,
  actions,
  danger,
  children
}: {
  back: ReactNode;
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  danger?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader breadcrumb={back} icon={icon} title={title} description={description} actions={actions} />
      <div role="alert" className="mt-4 space-y-2 empty:hidden">
        {danger}
      </div>
      <div className="mt-6 space-y-8 pb-6">{children}</div>
    </>
  );
}

export function DetailSection({
  title,
  actions,
  children
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0">
      <div className="mb-2 flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="flex-1 text-[17px] font-semibold leading-6">{title}</h2>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}
