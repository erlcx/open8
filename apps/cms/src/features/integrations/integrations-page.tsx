import { useState } from "react";
import { ExternalLink, Gamepad2, KeyRound, Plug, PlugZap, RefreshCw, Unplug } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  DescriptionItem,
  DescriptionList,
  ErrorState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
  Stack,
  useToast
} from "@openten8/ui";

import { errorMessage } from "@openten8/api-client";
import { CopyInput } from "../../components/copy-input";
import type { GameConnection, GameServerSummary } from "../../lib/api";
import {
  useConnectGameServer,
  useDisconnectGameServer,
  useGameConnections,
  useRotateGameServerKey,
  useTestGameConnection
} from "../../lib/integrations";
import { env } from "../../lib/env";
import { formatDateTime } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { useCommunityContext } from "../communities/community-layout";

/**
 * Game integration settings (`cms.integrations.manage`): connect the community's
 * ER:LC private server by its server key so the CAD gets live data (players,
 * positions, incoming 911 calls) and can run in-game commands. The raw key is
 * verified against ER:LC and stored encrypted by the integrations service — the
 * CMS only ever sees a recognition hint.
 */
export function IntegrationsPage() {
  const { community, viewer } = useCommunityContext();

  const query = useGameConnections({ enabled: viewer.canManageIntegrations });

  if (!viewer.canManageIntegrations) {
    return (
      <Stack gap="lg">
        <PageHeader eyebrow={community.name} title="Game integration" />
        <Forbidden description="You don't have permission to manage the game integration." />
      </Stack>
    );
  }

  const connection = query.data?.find((row) => row.provider === "erlc") ?? null;

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Game integration"
        description="Link your ER:LC private server to bring the CAD to life — who's in game, where they are on the map, and incoming 911 calls."
      />

      {query.isPending ? (
        <LoadingState label="Loading the game connection…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : connection && connection.configured ? (
        <ConnectedCard connection={connection} />
      ) : (
        <ConnectCard />
      )}
    </Stack>
  );
}

/** No key stored yet: the connect form. */
function ConnectCard() {
  const { toast } = useToast();
  const connect = useConnectGameServer();
  const [serverKey, setServerKey] = useState("");

  function submit() {
    connect.mutate(serverKey.trim(), {
      onSuccess: ({ server }) => {
        setServerKey("");
        toast({
          title: "Server connected",
          description: serverLine(server),
          variant: "success"
        });
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <Card className="p-5">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (serverKey.trim()) submit();
        }}
      >
        <Stack gap="md">
          <div className="flex items-center gap-2">
            <Plug aria-hidden className="size-4 text-muted-foreground" />
            <h2 className="font-medium">Connect your server</h2>
          </div>
          <Field required>
            <FieldLabel>ER:LC server key</FieldLabel>
            <FieldControl>
              <Input
                type="password"
                autoComplete="off"
                value={serverKey}
                onChange={(event) => setServerKey(event.target.value)}
                placeholder="ilcqmlNphdtxkGpdOvsu…"
              />
            </FieldControl>
            <FieldDescription>
              You'll find it in your ER:LC private server settings, under API. We check the key
              with ER:LC and keep it encrypted.
            </FieldDescription>
          </Field>
          <div>
            <Button type="submit" disabled={!serverKey.trim()} loading={connect.isPending}>
              <PlugZap aria-hidden />
              Connect
            </Button>
          </div>
        </Stack>
      </form>
    </Card>
  );
}

/** A key is stored: status, test, rotate, disconnect. */
function ConnectedCard({
  connection
}: {
  connection: GameConnection;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const test = useTestGameConnection();
  const rotate = useRotateGameServerKey();
  const disconnect = useDisconnectGameServer();
  const [newKey, setNewKey] = useState("");

  function runTest() {
    test.mutate(connection.id, {
      onSuccess: (result) => {
        if (result.ok) {
          toast({ title: "Connection is live", description: serverLine(result.server), variant: "success" });
        } else {
          toast({ title: "Connection failed", description: result.error, variant: "destructive" });
        }
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleDisconnect() {
    await disconnect.mutateAsync(connection.id);
    toast({ title: "Server disconnected", variant: "success" });
  }

  function rotateKey() {
    rotate.mutate(
      { connectionId: connection.id, serverKey: newKey.trim() },
      {
        onSuccess: ({ server }) => {
          setNewKey("");
          toast({ title: "Server key updated", description: serverLine(server), variant: "success" });
        },
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  return (
    <Stack gap="lg">
      <Card className="p-5">
        <Stack gap="md">
          <div className="flex flex-wrap items-center gap-2">
            <Gamepad2 aria-hidden className="size-4 text-muted-foreground" />
            <h2 className="font-medium">ER:LC private server</h2>
            <StatusBadge status={connection.status} />
          </div>

          <DescriptionList columns={2}>
            <DescriptionItem term="Server key">
              <span className="font-mono">•••• {connection.keyHint ?? "????"}</span>
            </DescriptionItem>
            <DescriptionItem term="Last synced">
              {connection.lastSyncedAt ? formatDateTime(connection.lastSyncedAt) : "Never"}
            </DescriptionItem>
          </DescriptionList>

          {connection.lastError ? (
            <Alert variant="destructive">
              <AlertTitle>Last error</AlertTitle>
              <AlertDescription>{connection.lastError}</AlertDescription>
            </Alert>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {connection.authorizationUrl ? (
              <Button asChild variant="outline">
                <a href={connection.authorizationUrl} target="_blank" rel="noreferrer">
                  <ExternalLink aria-hidden />
                  Authorize commands
                </a>
              </Button>
            ) : null}
            <Button variant="outline" onClick={runTest} loading={test.isPending}>
              <RefreshCw aria-hidden />
              Test connection
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                confirm({
                  title: "Disconnect this server?",
                  description:
                    "The stored server key is deleted. Live players, map positions, and 911 calls stop reaching the CAD until you paste a new key in.",
                  confirmLabel: "Disconnect server",
                  destructive: true,
                  onConfirm: handleDisconnect
                })
              }
              loading={disconnect.isPending}
            >
              <Unplug aria-hidden />
              Disconnect
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Disconnecting removes the key and turns off live data until you connect a new one.
          </p>
        </Stack>
      </Card>

      <WebhookCard connectionId={connection.id} />

      <Card className="p-5">
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (newKey.trim()) rotateKey();
          }}
        >
          <Stack gap="md">
            <div className="flex items-center gap-2">
              <KeyRound aria-hidden className="size-4 text-muted-foreground" />
              <h2 className="font-medium">Update the server key</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              Got a new key from ER:LC? Paste it here and it takes over right away.
            </p>
            <Field required>
              <FieldLabel>New server key</FieldLabel>
              <FieldControl>
                <Input
                  type="password"
                  autoComplete="off"
                  value={newKey}
                  onChange={(event) => setNewKey(event.target.value)}
                  placeholder="ilcqmlNphdtxkGpdOvsu…"
                />
              </FieldControl>
            </Field>
            <div>
              <Button type="submit" variant="outline" disabled={!newKey.trim()} loading={rotate.isPending}>
                Save new key
              </Button>
            </div>
          </Stack>
        </form>
      </Card>

      {dialog}
    </Stack>
  );
}

/** Optional: ER:LC pushes events here between syncs. */
function WebhookCard({ connectionId }: { connectionId: string }) {
  const url = `${window.location.origin}${env.integrationsUrl}/v1/webhooks/erlc/${connectionId}`;

  return (
    <Card className="p-5">
      <Field>
        <FieldLabel>Event webhook URL</FieldLabel>
        <CopyInput value={url} name="Webhook URL" />
        <FieldDescription>
          Paste it into the webhook setting of your ER:LC private server. New 911 calls then reach
          the CAD right away instead of at the next sync.
        </FieldDescription>
      </Field>
    </Card>
  );
}

function StatusBadge({ status }: { status: GameConnection["status"] }) {
  if (status === "connected") return <Badge variant="success">Connected</Badge>;
  if (status === "error") return <Badge variant="destructive">Error</Badge>;
  return <Badge variant="neutral">Disconnected</Badge>;
}

function serverLine(server: GameServerSummary): string {
  const name = server.name ?? "Your server";
  return `${name} · ${server.currentPlayers}/${server.maxPlayers} players online`;
}
