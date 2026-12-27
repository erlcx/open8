import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { cn, EmptyState } from "@open8/ui";

import { useCommunityContext } from "../communities/community-layout";
import { visibleSections } from "./sections";

/** Settings' own list of pages, beside the page that's open (above it on a phone). */
export function SettingsLayout() {
  const context = useCommunityContext();
  const { pathname } = useLocation();
  const sections = visibleSections(context.viewer, context.community);

  return (
    <div className="gap-10 lg:flex">
      <nav
        aria-label="Settings"
        className="-mx-1 mb-6 flex shrink-0 gap-1 overflow-x-auto px-1 pb-1 lg:mb-0 lg:w-44 lg:flex-col lg:overflow-visible lg:pb-0"
      >
        {sections.map(({ label, items }) => (
          <div key={items[0].to} className="flex shrink-0 gap-1 lg:mb-4 lg:flex-col lg:gap-0.5">
            {label ? (
              <h2 className="text-label hidden px-3 pb-1 lg:block">{label}</h2>
            ) : null}
            {items.map((item) => {
              const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "whitespace-nowrap rounded px-3 py-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-secondary font-semibold text-foreground"
                      : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="min-w-0 flex-1">
        <Outlet context={context} />
      </div>
    </div>
  );
}

/** Settings opens on the first page this person may use. */
export function SettingsIndex() {
  const { viewer, community } = useCommunityContext();
  const first = visibleSections(viewer, community)[0]?.items[0];
  return first ? (
    <Navigate to={first.to} replace />
  ) : (
    <EmptyState title="There are no settings your ranks let you change." />
  );
}
