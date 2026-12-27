import type { ReactNode } from "react";
import { createBrowserRouter, Link, RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { Button, Container, EmptyState, ToastProvider, TooltipProvider } from "@open8/ui";
import { AuthProvider, BrandingProvider, LoginPage, RequireAuth, createQueryClient } from "@open8/app-shell";

import { env } from "./lib/env";
import { cmsLogoUrl } from "./lib/branding";
import { usePageTitle } from "./lib/use-page-title";
import { UnsavedChangesPrompt } from "./lib/use-unsaved-changes";
import { AccountSettingsPage } from "./features/account/account-settings-page";
import { CommunityLayout } from "./features/communities/community-layout";
import { HomePage } from "./features/communities/home-page";
import { ViewAsProvider } from "./features/communities/view-as-context";
import { CommunitySettingsPage } from "./features/communities/community-settings-page";
import { MembersPage } from "./features/members/members-page";
import { AddMembersPage } from "./features/members/add-members-page";
import { MemberDetailPage } from "./features/members/member-detail-page";
import { HoursPage } from "./features/activity/hours-page";
import { LeavePage } from "./features/activity/leave-page";
import { StandingPage } from "./features/standing/standing-page";
import { WarningsPage } from "./features/warnings/warnings-page";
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
import { DepartmentRankPage, StaffRankPage } from "./features/ranks/rank-page";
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
import { ConnectionsPage } from "./features/status/connections-page";
import { JoiningPage } from "./features/settings/joining-page";
import { SettingsIndex, SettingsLayout } from "./features/settings/settings-layout";
import { ApplyPage } from "./features/apply/apply-page";
import { ApplyFormPage } from "./features/apply/apply-form-page";
import { JoinPage } from "./features/join/join-page";
import { OpenLayout, OutsideLayout } from "./components/open-layout";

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
            <Link to="/">Back to Home</Link>
          </Button>
        }
      />
    </Container>
  );
}

const TAGLINE =
  "Members, departments, ranks and records for your ER:LC community.";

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
      {
        element: <OpenLayout />,
        children: [
          { path: "/account", element: page("Account settings", <AccountSettingsPage />) },
          { path: "/apply", element: page("Apply", <ApplyPage />) },
          { path: "/apply/:formRef", element: <ApplyFormPage /> }
        ]
      },
      { element: <OutsideLayout />, children: [{ path: "/join/:code", element: <JoinPage /> }] },
      {
        element: <CommunityLayout />,
        children: [
          { index: true, element: page("Home", <HomePage />) },
          { path: "members", element: page("Members", <MembersPage />) },
          { path: "members/:membershipId", element: <MemberDetailPage /> },
          { path: "add-members", element: page("Add members", <AddMembersPage />) },
          { path: "hours", element: page("Hours", <HoursPage />) },
          { path: "leave", element: page("Leave", <LeavePage />) },
          { path: "warnings", element: page("Warnings", <WarningsPage />) },
          { path: "standing", element: page("Your standing", <StandingPage />) },
          { path: "departments", element: page("Departments", <DepartmentsPage />) },
          { path: "departments/:departmentId", element: <DepartmentDetailPage /> },
          { path: "departments/:departmentId/ranks/:rankId", element: <DepartmentRankPage /> },
          { path: "ranks", element: page("Staff ranks", <CommunityRanksPage />) },
          { path: "ranks/:rankId", element: <StaffRankPage /> },
          { path: "characters", element: page("Characters", <CharactersPage />) },
          { path: "characters/:characterId", element: <CharacterProfilePage /> },
          { path: "applications", element: page("Applications", <ApplicationsPage />) },
          { path: "applications/:formRef", element: <ApplicationFormPage /> },
          { path: "applications/:formRef/responses/:responseId", element: <ApplicationResponsePage /> },
          { path: "documents", element: page("Documents", <DocumentsPage />) },
          { path: "documents/:documentRef", element: <DocumentDetailPage /> },
          { path: "announcements", element: page("Announcements", <AnnouncementsPage />) },
          { path: "announcements/:announcementRef", element: <AnnouncementDetailPage /> },
          {
            path: "settings",
            element: <SettingsLayout />,
            children: [
              { index: true, element: page("Settings", <SettingsIndex />) },
              { path: "community", element: page("Community", <CommunitySettingsPage />) },
              { path: "joining", element: page("Joining", <JoiningPage />) },
              { path: "connections", element: page("Connections", <ConnectionsPage />) },
              { path: "connections/discord", element: page("Discord", <DiscordPage />) },
              { path: "connections/game-server", element: page("Game server", <IntegrationsPage />) },
              { path: "cad", element: page("CAD", <CadSettingsPage />) },
              { path: "licenses", element: page("Licenses", <LicenseTypesPage />) },
              { path: "licenses/:typeRef", element: <LicenseTypeDetailPage /> },
              { path: "record-forms", element: page("Record forms", <RecordSchemasPage />) },
              { path: "record-forms/:recordType", element: <RecordSchemaPage /> },
              { path: "lists", element: page("Penal code and lists", <DatasetsPage />) },
              { path: "lists/:datasetRef", element: <DatasetDetailPage /> },
              { path: "images", element: page("Images", <MediaLibraryPage />) },
              { path: "activity", element: page("Activity log", <AuditLogPage />) }
            ]
          }
        ]
      },
      { path: "*", element: page("Page not found", <NotFoundPage />) }
    ]
  }
], { basename: "/cms" });

export function App() {
  return (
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
  );
}
