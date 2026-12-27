import { Link } from "react-router-dom";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Stack, useToast } from "@openten8/ui";

import { type MemberDetail } from "../../lib/api";
import { errorMessage } from "@openten8/api-client";
import { useDiscordMemberStates, useResyncDiscordMember } from "../../lib/discord";
import { formatDateTime } from "../../lib/format";
import { useCommunityContext } from "../communities/community-layout";

/**
 * The member's Discord link status + sync state. Linking is managed globally in
 * Account settings (it belongs to the account), so this card is
 * read-only about the link itself: a member sees where to connect, and staff who
 * can manage members see the sync state and a per-member resync.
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
  const aggregate: "ok" | "error" | "skipped" | null = rows.some((s) => s.lastStatus === "error")
    ? "error"
    : rows.some((s) => s.lastStatus === "ok")
      ? "ok"
      : rows.length > 0
        ? "skipped"
        : null;
  const lastSyncedAt = rows.reduce<string | null>(
    (latest, s) => (s.lastSyncedAt && (!latest || s.lastSyncedAt > latest) ? s.lastSyncedAt : latest),
    null
  );
  const firstError = rows.find((s) => s.lastError)?.lastError ?? null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Discord</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap="md">
          <div className="space-y-0.5 text-sm">
            {linkedHandle ? (
              <p>
                Linked as <span className="font-medium">{linkedHandle}</span>
              </p>
            ) : isSelf ? (
              <p className="text-muted-foreground">
                Your Discord account isn't linked.{" "}
                <Link to="/account" className="font-medium text-foreground underline">
                  Connect it in Account settings
                </Link>{" "}
                to sync your roles.
              </p>
            ) : (
              <p className="text-muted-foreground">This member hasn't linked Discord.</p>
            )}
          </div>

          {isStaff ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
              <div className="space-y-0.5 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">Sync status</span>
                  {aggregate ? (
                    <Badge
                      variant={
                        aggregate === "ok"
                          ? "success"
                          : aggregate === "error"
                            ? "destructive"
                            : "neutral"
                      }
                    >
                      {aggregate}
                    </Badge>
                  ) : (
                    <Badge variant="neutral">never synced</Badge>
                  )}
                  {lastSyncedAt ? (
                    <span className="text-xs text-muted-foreground">{formatDateTime(lastSyncedAt)}</span>
                  ) : null}
                </div>
                {firstError ? <p className="text-xs text-destructive">{firstError}</p> : null}
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={resync.isPending || !linkedHandle}
                onClick={() =>
                  resync.mutate(undefined, {
                    onSuccess: () => toast({ title: "Member resync started", variant: "success" }),
                    onError: (err) =>
                      toast({ title: "Discord", description: errorMessage(err), variant: "destructive" })
                  })
                }
              >
                Resync
              </Button>
            </div>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}
