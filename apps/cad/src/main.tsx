import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Button, Container, EmptyState, ToastProvider, TooltipProvider } from "@openten8/ui";
import { AuthProvider, BrandingProvider, LoginPage, RequireAuth, createQueryClient } from "@openten8/app-shell";

import "./index.css";

import { env } from "./lib/env";
import { cadLogoUrl } from "./lib/branding";
import { CadLayout } from "./features/workspace/cad-layout";

const queryClient = createQueryClient();

/** Any URL that doesn't resolve — previously a blank white page. */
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

const TAGLINE =
  "Command live ER:LC operations — units, calls, dispatch, warrants, and records, built on the same members and civilians you manage in the CMS.";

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
      { path: "/", element: <CadLayout /> },
      { path: "*", element: <NotFoundPage /> }
    ]
  }
], { basename: "/cad" });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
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
  </StrictMode>
);
