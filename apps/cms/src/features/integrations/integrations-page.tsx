import { useState, type FormEvent } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
  StatusIndicator,
  useToast
} from "@open8/ui";

import { errorMessage } from "@open8/api-client";
import { BackLink } from "../../components/back-link";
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
 * Connects the community's ER:LC private server by its key. The integrations service checks
 * the key with ER:LC and keeps it encrypted; the CMS only ever sees how it ends.
 */
export function IntegrationsPage() {
  const { viewer } = useCommunityContext();
  const query = useGameConnections({ enabled: viewer.canManageIntegrations });

  if (!viewer.canManageIntegrations) {
    return <Forbidden description="You don't have permission to manage the game server." />;
  }

  const connection = query.data?.find((row) => row.provider === "erlc");

  return (
    <Stack gap="lg" className="max-w-2xl">
      <PageHeader
        breadcrumb={<BackLink to="/settings/connections">Connections</BackLink>}
        title="Game server"
      />

      {query.isPending ? (
        <LoadingState label="Loading the game server…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : connection?.configured ? (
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
          <p className="text-sm">
            Connect your private server and the CAD shows who's in the game, where they are on the map,
            and new 911 calls.
          </p>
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
              In ER:LC, open your private server's settings and look under API.
            </FieldDescription>
          </Field>
          <div>
            <Button type="submit" disabled={!serverKey.trim()} loading={connect.isPending}>
              Connect
            </Button>
          </div>
        </Stack>
      </form>
    </Card>
  );
}

/** A key is stored: test it, change it or disconnect. */
function ConnectedCard({ connection }: { connection: GameConnection }) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const test = useTestGameConnection();
  const disconnect = useDisconnectGameServer();
  const [changingKey, setChangingKey] = useState(false);

  function runTest() {
    test.mutate(connection.id, {
      onSuccess: (result) => {
        if (result.ok) {
          toast({ title: "The connection works", description: serverLine(result.server), variant: "success" });
        } else {
          toast({ title: "The connection doesn't work", description: result.error, variant: "destructive" });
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

  return (
    <Stack gap="lg">
      <Card className="flex flex-col gap-4 p-5">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-[17px] font-semibold leading-6">Your ER:LC server</h2>
            {connection.status === "error" ? (
              <StatusIndicator tone="error" label="Not working" />
            ) : connection.status === "disconnected" ? (
              <StatusIndicator tone="offline" label="Not connected" />
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            {connection.lastSyncedAt
              ? `Last synced ${formatDateTime(connection.lastSyncedAt)}`
              : "Not synced yet"}
            {connection.keyHint ? `. The key ends in ${connection.keyHint}.` : null}
          </p>
        </div>

        {connection.lastError ? (
          <Alert variant="destructive">
            <AlertTitle>The last sync failed</AlertTitle>
            <AlertDescription>{connection.lastError}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={runTest} loading={test.isPending}>
            Test connection
          </Button>
          <Button variant="outline" onClick={() => setChangingKey(true)}>
            Change key
          </Button>
          {connection.authorizationUrl ? (
            <Button asChild variant="outline">
              <a href={connection.authorizationUrl} target="_blank" rel="noreferrer">
                Allow commands in ER:LC
              </a>
            </Button>
          ) : null}
          <Button
            variant="outline"
            onClick={() =>
              confirm({
                title: "Disconnect your server?",
                description:
                  "The key is deleted. The CAD stops getting players, map positions and 911 calls until you connect again.",
                confirmLabel: "Disconnect",
                destructive: true,
                onConfirm: handleDisconnect
              })
            }
            loading={disconnect.isPending}
          >
            Disconnect
          </Button>
        </div>
      </Card>

      <WebhookCard connectionId={connection.id} />

      <ChangeKeyDialog connection={connection} open={changingKey} onOpenChange={setChangingKey} />
      {dialog}
    </Stack>
  );
}

function ChangeKeyDialog({
  connection,
  open,
  onOpenChange
}: {
  connection: GameConnection;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const rotate = useRotateGameServerKey();
  const [newKey, setNewKey] = useState("");

  function change(next: boolean) {
    onOpenChange(next);
    if (next) return;
    setNewKey("");
    rotate.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!newKey.trim()) return;
    rotate.mutate(
      { connectionId: connection.id, serverKey: newKey.trim() },
      {
        onSuccess: ({ server }) => {
          change(false);
          toast({ title: "Key changed", description: serverLine(server), variant: "success" });
        }
      }
    );
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent>
        <form noValidate onSubmit={submit}>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>Change key</DialogTitle>
              <DialogDescription>
                For when ER:LC gives you a new key, because the old one stops working then.
              </DialogDescription>
            </DialogHeader>
            <Field required error={rotate.isError ? errorMessage(rotate.error) : undefined}>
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
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => change(false)} disabled={rotate.isPending}>
                Cancel
              </Button>
              <Button type="submit" disabled={!newKey.trim()} loading={rotate.isPending}>
                Change key
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** ER:LC can push events here between syncs. */
function WebhookCard({ connectionId }: { connectionId: string }) {
  const url = `${window.location.origin}${env.integrationsUrl}/v1/webhooks/erlc/${connectionId}`;

  return (
    <Card className="p-5">
      <Field>
        <FieldLabel>Webhook address</FieldLabel>
        <CopyInput value={url} name="Webhook address" />
        <FieldDescription>
          Paste it into the webhook setting of your ER:LC server, and new 911 calls reach the CAD
          right away instead of at the next sync.
        </FieldDescription>
      </Field>
    </Card>
  );
}

function serverLine(server: GameServerSummary): string {
  const name = server.name ?? "Your server";
  return `${name}: ${server.currentPlayers} of ${server.maxPlayers} players online`;
}
