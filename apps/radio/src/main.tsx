import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Button, Container, EmptyState, ToastProvider, TooltipProvider } from "@openten8/ui";
import { AuthProvider, BrandingProvider, LoginPage, RequireAuth } from "@openten8/app-shell";
import { Radio } from "lucide-react";

import "./index.css";

import { env } from "./lib/env";
import { radioLogoUrl } from "./lib/branding";
import { queryClient } from "./lib/query-client";
import { RadioLayout } from "./features/workspace/radio-layout";

const TAGLINE =
  "Talk your ops in real time — voice channels wired to the same ranks, departments, and permissions you manage in the CMS, with callsign identity from the CAD.";

/** Any URL that doesn't resolve — previously a blank white page. */
function NotFoundPage() {
  return (
    <Container className="py-16">
      <EmptyState
        icon={<Radio aria-hidden />}
        title="Page not found"
        description="That link doesn't point anywhere in the Radio."
        action={
          <Button asChild size="sm" variant="outline">
            <Link to="/">Back to the Radio</Link>
          </Button>
        }
      />
    </Container>
  );
}

const router = createBrowserRouter([
  {
    path: "/login",
    element: (
      <LoginPage
        product="radio"
        tagline={TAGLINE}
        logoUrl={radioLogoUrl}
        devLoginEnabled={env.devLoginEnabled}
      />
    )
  },
  {
    element: <RequireAuth />,
    children: [
      // The channel slug is part of the URL so a net is linkable and Back works; both
      // shapes render the same workspace, which reads the slug from the params.
      { path: "/", element: <RadioLayout /> },
      { path: "/channels/:channelSlug", element: <RadioLayout /> },
      { path: "*", element: <NotFoundPage /> }
    ]
  }
], { basename: "/radio" });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrandingProvider apiUrl={env.apiUrl} product="radio">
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
