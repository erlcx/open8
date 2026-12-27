import { Link } from "react-router-dom";
import { Button, Card, CardTitle, useToast } from "@open8/ui";

import { type MemberDetail } from "../../lib/api";
import { errorMessage } from "@open8/api-client";
import { useDiscordMemberStates, useResyncDiscordMember } from "../../lib/discord";
import { formatDateTime } from "../../lib/format";
import { useCommunityContext } from "../communities/community-layout";

/** When someone's Discord roles were last updated. Linking Discord is up to them, on their account page. */
export function MemberDiscordCard({
  member
}: {
  member: MemberDetail;
}) {
  const { viewer } = useCommunityContext();
  const { toast } = useToast();

  const isSelf = viewer.accountId === member.account.id;
  const isStaff = viewer.canManageMembers;
  const linkedHandle = member.account.discordUsername;

  const states = useDiscordMemberStates(member.id, { enabled: isStaff });
  const resync = useResyncDiscordMember(member.id);

  // Their Discord name is at the top of the page. What's left is for staff, or a reminder to link.
  if (!isStaff && (!isSelf || linkedHandle)) return null;

  const rows = states.data ?? [];
  const problem = rows.find((state) => state.lastStatus === "error");
  const lastSyncedAt = rows
    .flatMap((state) => (state.lastStatus === "ok" ? (state.lastSyncedAt ?? []) : []))
    .sort()
    .at(-1);

  function updateRoles() {
    resync.mutate(undefined, {
      onSuccess: () => toast({ title: "Updating their roles", variant: "success" }),
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <Card className="grid gap-3 p-5 text-sm">
      <div>
        <CardTitle>Discord roles</CardTitle>
        {!linkedHandle ? (
          isSelf ? (
            <p className="text-muted-foreground">
              <Link to="/account" className="text-foreground underline underline-offset-2">
                Link your Discord account
              </Link>{" "}
              to get your roles.
            </p>
          ) : (
            <p className="text-muted-foreground">They haven't linked a Discord account.</p>
          )
        ) : problem ? (
          <p className="break-words text-destructive">
            Couldn't update their roles{problem.lastError ? `: ${problem.lastError}` : "."}
          </p>
        ) : (
          <p className="text-muted-foreground">
            {lastSyncedAt
              ? `Updated ${formatDateTime(lastSyncedAt)}`
              : rows.length > 0
                ? "They're not in your Discord server."
                : "Not updated yet."}
          </p>
        )}
      </div>
      {isStaff && linkedHandle ? (
        <Button
          variant="secondary"
          size="sm"
          className="justify-self-start"
          loading={resync.isPending}
          onClick={updateRoles}
        >
          Update roles
        </Button>
      ) : null}
    </Card>
  );
}
