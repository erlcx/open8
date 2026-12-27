import { useEffect, useRef } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { cn, EmptyState, Forbidden } from "@open8/ui";

import { IncidentPage } from "../fire-ems/incident-page";
import { IncidentsPage } from "../fire-ems/incidents-page";
import { useCad } from "../shell/cad-context";
import { BoloPage } from "./bolo-page";
import { BolosPage } from "./bolos-page";
import { CharacterPage } from "./character-page";
import { CharactersPage } from "./characters-page";
import { LeoRecordPage } from "./leo-record-page";
import { LeoRecordsPage } from "./leo-records-page";
import { visibleSections } from "./sections";
import { VehiclePage } from "./vehicle-page";
import { VehiclesPage } from "./vehicles-page";

const pages = {
  "/records/characters": { list: <CharactersPage />, detail: <CharacterPage /> },
  "/records/vehicles": { list: <VehiclesPage />, detail: <VehiclePage /> },
  "/records/bolos": { list: <BolosPage />, detail: <BoloPage /> },
  "/records/warrants": { list: <LeoRecordsPage type="warrant" />, detail: <LeoRecordPage type="warrant" /> },
  "/records/citations": { list: <LeoRecordsPage type="citation" />, detail: <LeoRecordPage type="citation" /> },
  "/records/arrests": { list: <LeoRecordsPage type="arrest" />, detail: <LeoRecordPage type="arrest" /> },
  "/records/fire-reports": { list: <IncidentsPage />, detail: <IncidentPage /> }
};

/** Everything on file, one kind at a time. The kinds stay beside whatever is open. */
export function RecordsPage() {
  const sections = visibleSections(useCad());
  const { pathname } = useLocation();
  const [, , kind, id] = pathname.split("/");
  const nav = useRef<HTMLElement>(null);

  // On a phone the row of kinds scrolls sideways: keep the open one in view.
  useEffect(() => {
    nav.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [kind, id]);

  if (sections.length === 0) {
    return (
      <Forbidden
        title="No records to show"
        description="Your ranks don't let you read any, or the community keeps none."
      />
    );
  }

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <nav
        ref={nav}
        aria-label="Records"
        className={cn(
          "shrink-0 gap-1 overflow-x-auto border-b border-border px-1.5 lg:flex lg:w-44 lg:flex-col lg:gap-0.5 lg:border-b-0 lg:border-r lg:p-3",
          id ? "hidden" : "flex"
        )}
      >
        {sections.map(({ path, label }) => (
          <Link
            key={path}
            to={path}
            aria-current={pathname.startsWith(path) ? "page" : undefined}
            className="whitespace-nowrap rounded px-2.5 py-2.5 text-sm font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:font-semibold aria-[current=page]:text-foreground lg:px-3 lg:py-1.5 lg:hover:bg-secondary/60 lg:aria-[current=page]:bg-secondary"
          >
            {label}
          </Link>
        ))}
      </nav>
      <div key={pathname} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-4 py-5 sm:px-8">
          <Routes>
            <Route index element={<Navigate to={sections[0].path} replace />} />
            {Object.entries(pages).map(([path, { list, detail }]) => {
              const allowed = sections.some((section) => section.path === path);
              const relative = path.slice("/records/".length);
              return [
                <Route key={path} path={relative} element={allowed ? list : <NotForYou />} />,
                <Route key={`${path}/id`} path={`${relative}/:id`} element={allowed ? detail : <NotForYou />} />
              ];
            })}
            <Route
              path="*"
              element={
                <EmptyState title="Page not found" description="That link doesn't point to a kind of record." />
              }
            />
          </Routes>
        </div>
      </div>
    </div>
  );
}

function NotForYou() {
  return (
    <Forbidden description="Your ranks don't let you read these records, or the community doesn't keep them." />
  );
}
