import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MessageSquare } from "lucide-react";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Badge,
  Button,
  Card,
  Container,
  LoadingState,
  PageHeader,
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
        title: "Couldn't link your Discord account",
        description:
          error === "already_linked"
            ? "That Discord account is already linked to someone else. Disconnect it there first."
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
          <PageHeader
            title="Account settings"
            description="Your identity and linked accounts."
            className="mb-8"
          />

          {isPending ? (
            <LoadingState label="Loading your account…" />
          ) : (
            <Stack gap="lg" className="max-w-2xl">
              <Card className="p-5">
                <div className="flex items-center gap-4">
                  <Avatar size="lg">
                    {session?.user?.image ? <AvatarImage src={session.user.image} alt={name} /> : null}
                    <AvatarFallback>{name.slice(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold">{name}</p>
                    {robloxUsername ? (
                      <p className="truncate text-sm text-muted-foreground">@{robloxUsername} on Roblox</p>
                    ) : null}
                    {email ? <p className="truncate text-sm text-muted-foreground">{email}</p> : null}
                  </div>
                </div>
              </Card>

              <Card className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <MessageSquare aria-hidden className="size-4 text-muted-foreground" />
                      <p className="text-base font-semibold">Discord</p>
                      {discordUsername ? <Badge variant="success">Connected</Badge> : null}
                    </div>
                    {discordUsername ? (
                      <p className="text-sm text-muted-foreground">
                        Linked as <span className="font-medium text-foreground">{discordUsername}</span>.
                        Your ranks and departments sync to Discord roles automatically.
                      </p>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Connect your Discord account so your ranks and departments sync to Discord
                        roles.
                      </p>
                    )}
                  </div>

                  {discordUsername ? (
                    <Button
                      variant="destructive"
                      loading={unlink.isPending}
                      onClick={() =>
                        confirm({
                          title: "Disconnect Discord?",
                          description:
                            "Your rank and department roles are removed, and you'd have to link again to get them back.",
                          confirmLabel: "Disconnect Discord",
                          destructive: true,
                          // Errors propagate: the dialog keeps itself open and reports them.
                          onConfirm: () => unlink.mutateAsync()
                        })
                      }
                    >
                      Disconnect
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
