import { PageHeader, Stack } from "@open8/ui";

import { MembersNav } from "../members/members-nav";

export function LeavePage() {
  return (
    <Stack gap="lg">
      <PageHeader title="Leave" />
      <MembersNav view="leave" />
    </Stack>
  );
}
