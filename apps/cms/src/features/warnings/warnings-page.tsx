import { PageHeader, Stack } from "@open8/ui";

import { MembersNav } from "../members/members-nav";

export function WarningsPage() {
  return (
    <Stack gap="lg">
      <PageHeader title="Warnings" />
      <MembersNav view="warnings" />
    </Stack>
  );
}
