import { createBrowserRouter, Link, RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Button, Container, EmptyState, ToastProvider, TooltipProvider } from "@open8/ui";
import { AuthProvider, BrandingProvider, LoginPage, RequireAuth, createQueryClient } from "@open8/app-shell";

import { env } from "./lib/env";
import { cadLogoUrl } from "./lib/branding";
import { CadHome, CadLayout } from "./features/shell/cad-layout";
import { BoardPage } from "./features/board/board-page";
import { CallsWindow } from "./features/board/calls-window";
import { UnitsWindow } from "./features/board/units-window";
import { PatrolPage } from "./features/patrol/patrol-page";
import { RecordsPage } from "./features/records/records-page";
import { MapPage } from "./features/map/map-page";
import { MapWindow } from "./features/map/map-window";
import { HistoryPage } from "./features/history/history-page";

const queryClient = createQueryClient();

function NotFoundPage() {
  return (
    <Container className="py-16">
      <EmptyState
        title="Page not found"
        description="That link doesn't point anywhere in the CAD."
        action={
          <Button asChild size="sm" variant="outline">
            <Link to="/">Back to the CAD</Link>
          </Button>
        }
      />
    </Container>
  );
}

const TAGLINE = "Units, calls and records for your ER:LC community.";

const router = createBrowserRouter([
  {
    path: "/login",
    element: (
      <LoginPage
        product="cad"
        tagline={TAGLINE}
        logoUrl={cadLogoUrl}
        devLoginEnabled={env.devLoginEnabled}
      />
    )
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <CadLayout />,
        children: [
          { path: "/", element: <CadHome /> },
          { path: "/board/:callNumber?", element: <BoardPage /> },
          { path: "/patrol", element: <PatrolPage /> },
          // The records area has its own routes inside.
          { path: "/records/*", element: <RecordsPage /> },
          { path: "/map", element: <MapPage /> },
          { path: "/history", element: <HistoryPage /> },
          { path: "/windows/calls", element: <CallsWindow /> },
          { path: "/windows/units", element: <UnitsWindow /> },
          { path: "/windows/map", element: <MapWindow /> },
          { path: "*", element: <NotFoundPage /> }
        ]
      }
    ]
  }
], { basename: "/cad" });

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrandingProvider apiUrl={env.apiUrl} product="cad">
        <AuthProvider authUrl={env.authUrl}>
          <TooltipProvider delayDuration={200}>
            <ToastProvider>
              <RouterProvider router={router} />
            </ToastProvider>
          </TooltipProvider>
        </AuthProvider>
      </BrandingProvider>
    </QueryClientProvider>
  );
}
