import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  Forbidden,
  LoadingState,
  PageHeader,
  Stack,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { BackLink } from "../../components/back-link";
import { api } from "../../lib/api";
import { useDiscord } from "../../lib/discord";
import { useCommunityContext } from "../communities/community-layout";
import { SetupGuide } from "../status/setup-guide";
import { useStatus } from "../status/use-status";
import { LatestSyncs } from "./latest-syncs";
import { RolesSection } from "./roles-section";
import { ServerCard } from "./server-card";
import { SyncReview } from "./sync-review";

const installErrorMessages: Record<string, string> = {
  invalid_state: "That link expired. Add the server again.",
  bot_not_in_guild: "The bot wasn't added to the server. Go through all of Discord's steps.",
  no_guild: "You didn't choose a server in Discord.",
  install_failed: "The server couldn't be added. Try again in a moment.",
  access_denied: "You cancelled in Discord."
};

export function DiscordPage() {
  const { viewer } = useCommunityContext();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const discord = useDiscord({ enabled: viewer.canManageDiscord });
  const status = useStatus({ enabled: viewer.canManageDiscord });
  const [reviewing, setReviewing] = useState(false);
  const review = () => setReviewing(true);

  useEffect(() => {
    const installError = searchParams.get("discordError");
    if (installError) {
      toast({
        title: "Couldn't add the server",
        description: installErrorMessages[installError] ?? "Something went wrong with Discord.",
        variant: "destructive"
      });
      searchParams.delete("discordError");
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams, toast]);

  if (!viewer.canManageDiscord) {
    return <Forbidden description="You don't have permission to manage Discord." />;
  }

  const connections = discord.data?.connections ?? [];
  const hasConnection = connections.length > 0;
  const bot = status.data?.find(({ key }) => key === "discord");
  const needsSetup = Boolean(bot?.missing.length);
  // A server that doesn't sync says so on its own card.
  const botProblem =
    (bot?.status === "error" || bot?.status === "unreachable") &&
    !connections.some((connection) => connection.status === "error")
      ? bot.message
      : null;

  return (
    <Stack gap="lg" className="max-w-4xl">
      <PageHeader
        breadcrumb={<BackLink to="/settings/connections">Connections</BackLink>}
        title="Discord"
        actions={
          hasConnection ? (
            <>
              <Button variant="outline" onClick={review}>
                Review and sync
              </Button>
              <AddServerButton variant="outline" />
            </>
          ) : undefined
        }
      />

      {discord.isPending || status.isPending ? (
        <LoadingState label="Checking Discord…" />
      ) : discord.isError ? (
        <ErrorState description={errorMessage(discord.error)} onRetry={() => discord.refetch()} />
      ) : (
        <>
          {bot && needsSetup ? (
            <Card className="p-5">
              <h2 className="mb-3 text-[17px] font-semibold leading-6">Set up the bot</h2>
              <SetupGuide check={bot} />
            </Card>
          ) : null}
          {botProblem ? (
            <Alert variant="destructive">
              <AlertTitle>The bot isn't working</AlertTitle>
              <AlertDescription>{botProblem}</AlertDescription>
            </Alert>
          ) : null}
          {hasConnection ? (
            <>
              {connections.map((connection) => (
                <ServerCard key={connection.id} connection={connection} onReview={review} />
              ))}
              <RolesSection connections={connections} onReview={review} />
              <LatestSyncs />
            </>
          ) : needsSetup ? null : (
            <EmptyState
              title="No Discord servers yet"
              description="Add the bot to a server where you have the Manage Server permission."
              action={<AddServerButton />}
            />
          )}
        </>
      )}

      <Dialog open={reviewing} onOpenChange={setReviewing}>
        <DialogContent className="sm:max-w-xl">
          <SyncReview onDone={() => setReviewing(false)} />
        </DialogContent>
      </Dialog>
    </Stack>
  );
}

/** Goes to Discord to add the bot to a server, and comes back here. */
function AddServerButton({ variant }: { variant?: "outline" }) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  async function connect() {
    setLoading(true);
    try {
      window.location.href = await api.getDiscordInstallUrl();
    } catch (err) {
      toast({ title: errorMessage(err), variant: "destructive" });
      setLoading(false);
    }
  }

  return (
    <Button variant={variant} onClick={connect} loading={loading}>
      Add a server
    </Button>
  );
}
