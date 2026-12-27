import { Link } from "react-router-dom";
import { Button, Card, CardTitle, useToast } from "@open8/ui";

import { type MemberDetail } from "../../lib/api";
import { errorMessage } from "@open8/api-client";
import { useDiscordMemberStates, useResyncDiscordMember } from "../../lib/discord";
import { formatDateTime } from "../../lib/format";
import { useCommunityContext } from "../communities/community-layout";

/**
 * Someone's Discord link and when their roles were last updated. The link belongs to the
 * account, so it's managed on the account page; staff can only update the roles from here.
 */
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

  // Nothing actionable or informative for a non-staff viewer looking at someone else.
  if (!isSelf && !isStaff) {
    return null;
  }

  const rows = states.data ?? [];
  const problem = rows.find((state) => state.lastStatus === "error");
  const lastSyncedAt = rows
    .flatMap((state) => (state.lastStatus === "ok" ? (state.lastSyncedAt ?? []) : []))
    .sort()
    .at(-1);

  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="min-w-0 space-y-1 text-sm">
        <CardTitle>Discord</CardTitle>
        {linkedHandle ? (
          <p>
            Linked as <span className="font-semibold">{linkedHandle}</span>
          </p>
        ) : isSelf ? (
          <p className="text-muted-foreground">
            <Link to="/account" className="font-semibold text-foreground underline">
              Link your Discord account
            </Link>{" "}
            to get your roles.
          </p>
        ) : (
          <p className="text-muted-foreground">Hasn't linked a Discord account.</p>
        )}
        {isStaff && linkedHandle ? (
          problem ? (
            <p className="text-destructive">
              Couldn't update their roles{problem.lastError ? `: ${problem.lastError}` : "."}
            </p>
          ) : (
            <p className="text-muted-foreground">
              {lastSyncedAt
                ? `Roles updated ${formatDateTime(lastSyncedAt)}`
                : rows.length > 0
                  ? "Not in your Discord server"
                  : "Roles not updated yet"}
            </p>
          )
        ) : null}
      </div>
      {isStaff && linkedHandle ? (
        <Button
          variant="secondary"
          size="sm"
          loading={resync.isPending}
          onClick={() =>
            resync.mutate(undefined, {
              onSuccess: () => toast({ title: "Updating their roles", variant: "success" }),
              onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
            })
          }
        >
          Update roles
        </Button>
      ) : null}
    </Card>
  );
}
