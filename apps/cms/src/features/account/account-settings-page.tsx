import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  Container,
  LoadingState,
  PageHeader,
  PersonAvatar,
  Stack,
  useToast
} from "@open8/ui";

import { AppHeader } from "../../components/app-header";
import { api, discordLinkUrl } from "../../lib/api";
import { useConfirm } from "../../lib/use-confirm";
import { useSession } from "@open8/app-shell";

export function AccountSettingsPage() {
  const { data: session, isPending } = useSession();
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  // Surface (and clear) the result of returning from the Discord link flow.
  useEffect(() => {
    const linked = searchParams.get("discordLinked");
    const error = searchParams.get("discordError");
    if (!linked && !error) {
      return;
    }
    if (linked) {
      toast({ title: "Discord connected", variant: "success" });
    } else if (error) {
      toast({
        title: "Couldn't connect your Discord account",
        description:
          error === "already_linked"
            ? "That Discord account is already connected to someone else. Disconnect it there first."
            : "Try again in a moment.",
        variant: "destructive"
      });
    }
    void queryClient.invalidateQueries({ queryKey: ["auth", "session"] });
    searchParams.delete("discordLinked");
    searchParams.delete("discordError");
    setSearchParams(searchParams, { replace: true });
  }, [searchParams, setSearchParams, toast, queryClient]);

  const unlink = useMutation({
    mutationFn: () => api.unlinkDiscord(),
    onSuccess: () => {
      toast({ title: "Discord disconnected", variant: "success" });
      void queryClient.invalidateQueries({ queryKey: ["auth", "session"] });
    }
  });

  const name = session?.user?.name ?? "Account";
  const robloxUsername = session?.account?.robloxUsername ?? null;
  const email = session?.user?.email ?? null;
  const discordUsername = session?.account?.discordUsername ?? null;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <AppHeader />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <Container className="py-8">
          <PageHeader title="Account settings" className="mb-6" />

          {isPending ? (
            <LoadingState label="Loading your account…" />
          ) : (
            <Stack gap="lg" className="max-w-2xl">
              <Card className="p-5">
                <div className="flex items-center gap-4">
                  <PersonAvatar size="lg" name={name} src={session?.user?.image} />
                  <div className="min-w-0">
                    <h2 className="truncate text-[17px] font-semibold leading-6">{name}</h2>
                    {robloxUsername ? (
                      <p className="truncate text-sm text-muted-foreground">@{robloxUsername} on Roblox</p>
                    ) : null}
                    {email ? <p className="truncate text-sm text-muted-foreground">{email}</p> : null}
                  </div>
                </div>
              </Card>

              <Card className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-[17px] font-semibold leading-6">Discord</h2>
                    <p className="text-sm text-muted-foreground">
                      {discordUsername ? (
                        <>
                          Connected as <span className="font-medium text-foreground">{discordUsername}</span>.
                          Your ranks and departments give you your roles.
                        </>
                      ) : (
                        "Connect it to get the Discord roles for your ranks and departments."
                      )}
                    </p>
                  </div>

                  {discordUsername ? (
                    <Button
                      variant="outline"
                      loading={unlink.isPending}
                      onClick={() =>
                        confirm({
                          title: "Disconnect Discord?",
                          description:
                            "You lose the Discord roles that came from your ranks and departments until you connect again.",
                          confirmLabel: "Disconnect Discord",
                          destructive: true,
                          // Errors propagate: the dialog keeps itself open and reports them.
                          onConfirm: () => unlink.mutateAsync()
                        })
                      }
                    >
                      Disconnect Discord
                    </Button>
                  ) : (
                    <Button
                      onClick={() => {
                        window.location.href = discordLinkUrl(window.location.href);
                      }}
                    >
                      Connect Discord
                    </Button>
                  )}
                </div>
              </Card>
            </Stack>
          )}
        </Container>
      </main>
      {dialog}
    </div>
  );
}
