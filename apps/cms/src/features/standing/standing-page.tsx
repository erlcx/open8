import { PageHeader, Stack } from "@open8/ui";

import { OwnWarnings } from "../warnings/own-warnings";

export function StandingPage() {
  return (
    <Stack gap="lg">
      <PageHeader title="Your standing" />
      <OwnWarnings />
    </Stack>
  );
}
