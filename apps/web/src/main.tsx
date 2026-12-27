import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, BrandingProvider, LoginPage, RequireAuth, createQueryClient } from "@openten8/app-shell";
import { ToastProvider, TooltipProvider, brandAssetUrl } from "@openten8/ui";

import "./index.css";

import { env } from "./env";
import { Launcher } from "./launcher";

const queryClient = createQueryClient();

const router = createBrowserRouter([
  {
    path: "/login",
    element: (
      <LoginPage
        tagline="One account for your community, live operations, and team communications."
        logoUrl={brandAssetUrl(env.cdnUrl, "openten8-wordmark", 390)}
        devLoginEnabled={env.devLoginEnabled}
      />
    )
  },
  {
    element: <RequireAuth />,
    children: [{ path: "/", element: <Launcher /> }]
  }
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrandingProvider apiUrl={env.apiUrl}>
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
