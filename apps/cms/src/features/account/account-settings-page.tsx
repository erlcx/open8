import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Card, LoadingState, PageHeader, PersonAvatar, Stack, useToast } from "@open8/ui";
import { useSession } from "@open8/app-shell";

import { api } from "../../lib/api";
import { usePublicCommunity } from "../../lib/communities";
import { linkDiscord, useDiscordLinkResult } from "../../lib/discord-link";
import { invalidateCommunity } from "../../lib/query-keys";
import { useConfirm } from "../../lib/use-confirm";

export function AccountSettingsPage() {
  const { data: session, isPending } = useSession();
  const site = usePublicCommunity().data;
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const queryClient = useQueryClient();
  useDiscordLinkResult();

  const unlink = useMutation({
    mutationFn: () => api.unlinkDiscord(),
    onSuccess: () => {
      toast({ title: "Discord unlinked", variant: "success" });
      void queryClient.invalidateQueries({ queryKey: ["auth", "session"] });
      void invalidateCommunity(queryClient);
    }
  });

  if (isPending) return <LoadingState label="Loading your account…" />;

  const name = session?.user.name ?? "Account";
  const { robloxUsername, discordUsername } = session?.account ?? {};
  const email = session?.user.email;
  const canLink = Boolean(site?.community && site.discordConnected);

  return (
    <Stack gap="lg" className="max-w-2xl">
      <PageHeader title="Account settings" />

      <Card className="flex items-center gap-4 p-5">
        <PersonAvatar size="lg" name={name} src={session?.user.image} />
        <div className="min-w-0">
          <h2 className="truncate text-[17px] font-semibold leading-6">{name}</h2>
          {robloxUsername ? (
            <p className="truncate text-sm text-muted-foreground">@{robloxUsername} on Roblox</p>
          ) : null}
          {email ? <p className="truncate text-sm text-muted-foreground">{email}</p> : null}
        </div>
      </Card>

      {discordUsername || site?.community ? (
        <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="text-[17px] font-semibold leading-6">Discord</h2>
            <p className="text-sm text-muted-foreground">
              {discordUsername ? (
                <>
                  Linked as <span className="font-medium text-foreground">{discordUsername}</span>. Your
                  ranks and departments give you your roles.
                </>
              ) : canLink ? (
                "Link it to get the Discord roles for your ranks and departments."
              ) : (
                "This community hasn't connected its Discord server yet."
              )}
            </p>
          </div>
          {discordUsername ? (
            <Button
              variant="outline"
              loading={unlink.isPending}
              onClick={() =>
                confirm({
                  title: "Unlink Discord?",
                  description:
                    "You lose the Discord roles that came from your ranks and departments until you link it again.",
                  confirmLabel: "Unlink Discord",
                  destructive: true,
                  // Errors propagate: the dialog keeps itself open and reports them.
                  onConfirm: () => unlink.mutateAsync()
                })
              }
            >
              Unlink Discord
            </Button>
          ) : canLink ? (
            <Button onClick={linkDiscord}>Link Discord</Button>
          ) : null}
        </Card>
      ) : null}
      {dialog}
    </Stack>
  );
}
