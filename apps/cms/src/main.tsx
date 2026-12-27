import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Button, Container, EmptyState, ToastProvider, TooltipProvider } from "@openten8/ui";
import { AuthProvider, BrandingProvider, LoginPage, RequireAuth, createQueryClient } from "@openten8/app-shell";

import "./index.css";

import { env } from "./lib/env";
import { cmsLogoUrl } from "./lib/branding";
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
      </ViewAsProvider>
    ),
    children: [
      { path: "/account", element: <AccountSettingsPage /> },
      {
        // Applicant-facing surface — outside the membership-gated workspace.
        path: "/apply",
        element: <ApplyLayout />,
        children: [
          { index: true, element: <ApplyPage /> },
          { path: ":formRef", element: <ApplyFormPage /> }
        ]
      },
      {
        element: <CommunityLayout />,
        children: [
          { index: true, element: <CommunityOverview /> },
          { path: "members", element: <MembersPage /> },
          { path: "members/:membershipId", element: <MemberDetailPage /> },
          { path: "departments", element: <DepartmentsPage /> },
          { path: "departments/:departmentId", element: <DepartmentDetailPage /> },
          { path: "ranks", element: <CommunityRanksPage /> },
          { path: "civilians", element: <CharactersPage /> },
          { path: "civilians/:characterId", element: <CharacterProfilePage /> },
          { path: "records/schemas", element: <RecordSchemasPage /> },
          { path: "records/schemas/:recordType", element: <RecordSchemaPage /> },
          { path: "records/datasets", element: <DatasetsPage /> },
          { path: "records/datasets/:datasetRef", element: <DatasetDetailPage /> },
          { path: "records/license-types", element: <LicenseTypesPage /> },
          { path: "records/license-types/:typeRef", element: <LicenseTypeDetailPage /> },
          { path: "applications", element: <ApplicationsPage /> },
          { path: "applications/:formRef", element: <ApplicationFormPage /> },
          { path: "applications/:formRef/responses/:responseId", element: <ApplicationResponsePage /> },
          { path: "documents", element: <DocumentsPage /> },
          { path: "documents/:documentRef", element: <DocumentDetailPage /> },
          { path: "announcements", element: <AnnouncementsPage /> },
          { path: "announcements/:announcementRef", element: <AnnouncementDetailPage /> },
          { path: "audit", element: <AuditLogPage /> },
          { path: "media", element: <MediaLibraryPage /> },
          { path: "discord", element: <DiscordPage /> },
          { path: "cad", element: <CadSettingsPage /> },
          { path: "integrations", element: <IntegrationsPage /> },
          { path: "status", element: <StatusPage /> },
          { path: "settings", element: <CommunitySettingsPage /> }
        ]
      },
      { path: "*", element: <NotFoundPage /> }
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
