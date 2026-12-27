import { PageHeader, Stack } from "@open8/ui";

import { MembersNav } from "../members/members-nav";

export function HoursPage() {
  return (
    <Stack gap="lg">
      <PageHeader title="Hours" />
      <MembersNav view="hours" />
    </Stack>
  );
}
