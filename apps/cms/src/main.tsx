import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Button, Container, EmptyState, ToastProvider, TooltipProvider } from "@open8/ui";
import { AuthProvider, BrandingProvider, LoginPage, RequireAuth, createQueryClient } from "@open8/app-shell";

import "./index.css";

import { env } from "./lib/env";
import { cmsLogoUrl } from "./lib/branding";
import { usePageTitle } from "./lib/use-page-title";
import { UnsavedChangesPrompt } from "./lib/use-unsaved-changes";
import { AccountSettingsPage } from "./features/account/account-settings-page";
import { CommunityLayout } from "./features/communities/community-layout";
import { CommunityOverview } from "./features/communities/community-overview";
import { ViewAsProvider } from "./features/communities/view-as-context";
import { CommunitySettingsPage } from "./features/communities/community-settings-page";
import { MembersPage } from "./features/members/members-page";
import { MemberDetailPage } from "./features/members/member-detail-page";
import { DepartmentsPage } from "./features/departments/departments-page";
import { DepartmentDetailPage } from "./features/departments/department-detail-page";
import { RecordSchemasPage } from "./features/records/record-schemas-page";
import { RecordSchemaPage } from "./features/records/record-schema-page";
import { DatasetsPage } from "./features/records/datasets-page";
import { DatasetDetailPage } from "./features/records/dataset-detail-page";
import { CharactersPage } from "./features/civilians/characters-page";
import { CharacterProfilePage } from "./features/civilians/character-profile-page";
import { LicenseTypesPage } from "./features/licenses/license-types-page";
import { LicenseTypeDetailPage } from "./features/licenses/license-type-detail-page";
import { CommunityRanksPage } from "./features/ranks/community-ranks-page";
import { ApplicationsPage } from "./features/applications/applications-page";
import { ApplicationFormPage } from "./features/applications/application-form-page";
import { ApplicationResponsePage } from "./features/applications/application-response-page";
import { DocumentsPage } from "./features/documents/documents-page";
import { DocumentDetailPage } from "./features/documents/document-detail-page";
import { AnnouncementsPage } from "./features/announcements/announcements-page";
import { AnnouncementDetailPage } from "./features/announcements/announcement-detail-page";
import { AuditLogPage } from "./features/audit/audit-log-page";
import { MediaLibraryPage } from "./features/media/media-library-page";
import { DiscordPage } from "./features/discord/discord-page";
import { CadSettingsPage } from "./features/cad/cad-settings-page";
import { IntegrationsPage } from "./features/integrations/integrations-page";
import { StatusPage } from "./features/status/status-page";
import { ApplyLayout } from "./features/apply/apply-layout";
import { ApplyPage } from "./features/apply/apply-page";
import { ApplyFormPage } from "./features/apply/apply-form-page";

const queryClient = createQueryClient();

/** Any URL that doesn't resolve — previously a blank white page. */
function NotFoundPage() {
  return (
    <Container className="py-16">
      <EmptyState
        title="Page not found"
        description="That link doesn't point anywhere in the CMS."
        action={
          <Button asChild size="sm" variant="outline">
            <Link to="/">Back to the overview</Link>
          </Button>
        }
      />
    </Container>
  );
}

const TAGLINE =
  "Run your whole ER:LC community — members, departments, ranks, and records, with the Discord and CAD integrations that keep everything in sync.";

/** Names the browser tab. Pages about one thing name it themselves, once they've loaded it. */
function Page({ title, children }: { title: string; children: ReactNode }) {
  usePageTitle(title);
  return children;
}

const page = (title: string, element: ReactNode) => (
  <Page key={title} title={title}>
    {element}
  </Page>
);

const router = createBrowserRouter([
  {
    path: "/login",
    element: (
      <LoginPage
        product="cms"
        tagline={TAGLINE}
        logoUrl={cmsLogoUrl}
        devLoginEnabled={env.devLoginEnabled}
      />
    )
  },
  {
    element: (
      <ViewAsProvider>
        <RequireAuth />
        <UnsavedChangesPrompt />
      </ViewAsProvider>
    ),
    children: [
      { path: "/account", element: page("Account settings", <AccountSettingsPage />) },
      {
        // Applicant-facing surface — outside the membership-gated workspace.
        path: "/apply",
        element: <ApplyLayout />,
        children: [
          { index: true, element: page("Apply", <ApplyPage />) },
          { path: ":formRef", element: <ApplyFormPage /> }
        ]
      },
      {
        element: <CommunityLayout />,
        children: [
          { index: true, element: page("Overview", <CommunityOverview />) },
          { path: "members", element: page("Members", <MembersPage />) },
          { path: "members/:membershipId", element: <MemberDetailPage /> },
          { path: "departments", element: page("Departments", <DepartmentsPage />) },
          { path: "departments/:departmentId", element: <DepartmentDetailPage /> },
          { path: "ranks", element: page("Community ranks", <CommunityRanksPage />) },
          { path: "civilians", element: page("Civilians", <CharactersPage />) },
          { path: "civilians/:characterId", element: <CharacterProfilePage /> },
          { path: "records/schemas", element: page("Record schemas", <RecordSchemasPage />) },
          { path: "records/schemas/:recordType", element: <RecordSchemaPage /> },
          { path: "records/datasets", element: page("Datasets", <DatasetsPage />) },
          { path: "records/datasets/:datasetRef", element: <DatasetDetailPage /> },
          { path: "records/license-types", element: page("License types", <LicenseTypesPage />) },
          { path: "records/license-types/:typeRef", element: <LicenseTypeDetailPage /> },
          { path: "applications", element: page("Applications", <ApplicationsPage />) },
          { path: "applications/:formRef", element: <ApplicationFormPage /> },
          { path: "applications/:formRef/responses/:responseId", element: <ApplicationResponsePage /> },
          { path: "documents", element: page("Documents", <DocumentsPage />) },
          { path: "documents/:documentRef", element: <DocumentDetailPage /> },
          { path: "announcements", element: page("Announcements", <AnnouncementsPage />) },
          { path: "announcements/:announcementRef", element: <AnnouncementDetailPage /> },
          { path: "audit", element: page("Audit log", <AuditLogPage />) },
          { path: "media", element: page("Media library", <MediaLibraryPage />) },
          { path: "discord", element: page("Discord", <DiscordPage />) },
          { path: "cad", element: page("CAD modules", <CadSettingsPage />) },
          { path: "integrations", element: page("Game integration", <IntegrationsPage />) },
          { path: "status", element: page("Status", <StatusPage />) },
          { path: "settings", element: page("Settings", <CommunitySettingsPage />) }
        ]
      },
      { path: "*", element: page("Page not found", <NotFoundPage />) }
    ]
  }
], { basename: "/cms" });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrandingProvider apiUrl={env.apiUrl} product="cms">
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
