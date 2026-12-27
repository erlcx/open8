import { Outlet } from "react-router-dom";
import { Container } from "@open8/ui";

import { AppHeader } from "../../components/app-header";

/**
 * A minimal shell for the applicant-facing apply pages. Unlike the community
 * workspace it doesn't require membership, so prospective members can reach it.
 */
export function ApplyLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <AppHeader />
      <main className="flex-1">
        <Container className="max-w-2xl py-8">
          <Outlet />
        </Container>
      </main>
    </div>
  );
}
