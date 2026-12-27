import { useState, type FormEvent, type ReactNode } from "react";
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
import { BackLink } from "@open8/app-shell";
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

/** Quick enough to type a command in the game and see it arrive here. */
const REFRESH_MS = 4_000;

/**
 * Connects the community's ER:LC private server by its key. The integrations service checks
 * the key with ER:LC and keeps it encrypted; the CMS only ever sees how it ends.
 */
export function IntegrationsPage() {
  const { viewer } = useCommunityContext();
  const query = useGameConnections({
    enabled: viewer.canManageIntegrations,
    refetchInterval: REFRESH_MS
  });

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
        <ConnectedCard connection={connection} checkedAt={query.dataUpdatedAt} />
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
function ConnectedCard({
  connection,
  checkedAt
}: {
  connection: GameConnection;
  checkedAt: number;
}) {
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

      <WebhookCard connection={connection} checkedAt={checkedAt} />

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

const COMMANDS: { command: string; effect: string }[] = [
  { command: ";ts PLATE REASON", effect: "Starts a traffic stop with them on it, where they are." },
  { command: ";panic", effect: "Calls for help, like the panic button." }
];

/** Has the game send 911 calls and chat commands here, and shows whether they arrive. */
function WebhookCard({ connection, checkedAt }: { connection: GameConnection; checkedAt: number }) {
  const url = `${window.location.origin}${env.integrationsUrl}/v1/webhooks/erlc/${connection.id}`;

  return (
    <Card className="flex flex-col gap-5 p-5">
      <div>
        <h2 className="text-[17px] font-semibold leading-6">911 calls and chat commands</h2>
        <p className="text-sm text-muted-foreground">
          The game can send new 911 calls right away, and what members type in its chat.
        </p>
      </div>

      <Field>
        <FieldLabel>Webhook address</FieldLabel>
        <CopyInput value={url} name="Webhook address" />
        <FieldDescription>
          In your private server's settings, search for Event Webhook and paste it there. Don't share
          it.
          {url.startsWith("https:")
            ? null
            : " ER:LC only takes addresses that start with https, so this one won't work there."}
        </FieldDescription>
      </Field>

      <div>
        <h3 className="text-sm font-medium">What members on duty can type in the game's chat</h3>
        <dl className="mt-1 text-sm">
          {COMMANDS.map(({ command, effect }) => (
            <div key={command} className="py-1 sm:flex sm:gap-4">
              <dt className="shrink-0 sm:w-40">
                <code>{command}</code>
              </dt>
              <dd className="text-muted-foreground">{effect}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="border-t border-border pt-4 text-sm">
        <p>
          Type <code>;test</code> in the game's chat to check it. The result shows up here.
        </p>
        <WebhookResult connection={connection} checkedAt={checkedAt} />
      </div>
    </Card>
  );
}

function WebhookResult({
  connection: { lastEventAt, lastCommandAt },
  checkedAt
}: {
  connection: GameConnection;
  /** When the page last asked, in milliseconds. */
  checkedAt: number;
}) {
  let result: ReactNode;
  if (!lastEventAt) {
    result = <StatusIndicator tone="offline" label="Nothing has arrived from the game yet." />;
  } else if (!lastCommandAt) {
    result = (
      <>
        <StatusIndicator tone="away" label={`Your game reaches Open8. Last heard ${timeAgo(lastEventAt, checkedAt)}.`} />
        <p className="text-muted-foreground">
          No command has been read yet. If someone already typed <code>;test</code>, Open8 can't read
          the commands your game sends. 911 calls still reach the CAD.
        </p>
      </>
    );
  } else {
    result = (
      <>
        <StatusIndicator tone="online" label={`Commands work. The last one came ${timeAgo(lastCommandAt, checkedAt)}.`} />
        {lastEventAt > lastCommandAt ? (
          <p className="text-muted-foreground">Last heard from the game {timeAgo(lastEventAt, checkedAt)}.</p>
        ) : null}
      </>
    );
  }
  return (
    <div role="status" className="mt-2 space-y-1">
      {result}
    </div>
  );
}

function timeAgo(value: string, now: number): string {
  const minutes = Math.floor((now - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `on ${formatDateTime(value)}`;
}

function serverLine(server: GameServerSummary): string {
  const name = server.name ?? "Your server";
  return `${name}: ${server.currentPlayers} of ${server.maxPlayers} players online`;
}
