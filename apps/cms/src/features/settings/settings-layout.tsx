import { useSyncExternalStore } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { Card, cn, EmptyState, PageHeader, Stack } from "@open8/ui";

import { BackLink } from "../../components/back-link";
import { useCommunityContext } from "../communities/community-layout";
import { visibleSections } from "./sections";

/** Tailwind's `lg`: from here the list of pages fits beside the page that's open. */
const wide = window.matchMedia("(min-width: 1024px)");

function useWide() {
  return useSyncExternalStore(
    (onChange) => {
      wide.addEventListener("change", onChange);
      return () => wide.removeEventListener("change", onChange);
    },
    () => wide.matches
  );
}

/** The list of pages stays beside the open one. Narrower screens get it as a page of its own. */
export function SettingsLayout() {
  const context = useCommunityContext();
  const { pathname } = useLocation();
  const sections = visibleSections(context.viewer, context.community);
  // Pages further down have their own way back, to the page they came from.
  const isSection = sections.some(({ items }) => items.some((item) => item.to === pathname));

  return (
    <div className="gap-10 lg:flex">
      <nav aria-label="Settings" className="hidden w-44 shrink-0 lg:block">
        {sections.map(({ label, items }) => (
          <div key={items[0].to} className="mb-4 flex flex-col gap-0.5">
            {label ? <h2 className="text-label px-3 pb-1">{label}</h2> : null}
            {items.map((item) => {
              const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded px-3 py-1.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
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
        {isSection ? (
          <div className="mb-2 flex lg:hidden">
            <BackLink to="/settings">Settings</BackLink>
          </div>
        ) : null}
        <Outlet context={context} />
      </div>
    </div>
  );
}

/** Settings itself: the list of pages, or the first of them where the list is always on screen. */
export function SettingsIndex() {
  const { viewer, community } = useCommunityContext();
  const isWide = useWide();
  const sections = visibleSections(viewer, community);

  if (sections.length === 0) {
    return <EmptyState title="There are no settings your ranks let you change." />;
  }
  if (isWide) return <Navigate to={sections[0].items[0].to} replace />;

  return (
    <Stack gap="lg">
      <PageHeader title="Settings" />
      {sections.map(({ label, items }) => (
        <section key={items[0].to}>
          {label ? <h2 className="mb-3 text-[17px] font-semibold leading-6">{label}</h2> : null}
          <Card>
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="flex min-h-12 items-center justify-between gap-4 px-5 py-3 text-sm font-semibold outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    {item.label}
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ))}
    </Stack>
  );
}
