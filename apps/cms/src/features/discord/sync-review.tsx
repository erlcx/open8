import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorState,
  LoadingState,
  Stack,
  useToast
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import {
  useDiscordSyncPreview,
  useResyncDiscord
} from "../../lib/discord";

/** Shows what a sync would change in Discord, and runs it once staff confirm. */
export function SyncReview({ onDone }: { onDone: () => void }) {
  const { toast } = useToast();
  const preview = useDiscordSyncPreview();
  const resync = useResyncDiscord();
  const servers = preview.data ?? [];

  return (
    <Stack gap="md">
      <DialogHeader>
        <DialogTitle>Review role changes</DialogTitle>
        <DialogDescription>Nothing changes in Discord until you sync.</DialogDescription>
      </DialogHeader>

      {preview.isFetching ? (
        <LoadingState label="Comparing roles with Discord…" />
      ) : preview.isError ? (
        <ErrorState description={errorMessage(preview.error)} onRetry={() => preview.refetch()} />
      ) : (
        <div className="max-h-96 space-y-4 overflow-y-auto">
          {servers.map((server) => (
            <div key={server.connectionId} className="space-y-2">
              <p className="text-sm font-semibold">{server.guildName ?? "Discord server"}</p>
              {server.error ? (
                <Alert variant="destructive">
                  <AlertTitle>Couldn't check this server</AlertTitle>
                  <AlertDescription>
                    {server.error}. Roles you added here stay off until you've reviewed them.
                  </AlertDescription>
                </Alert>
              ) : server.roles.length === 0 && server.renames.length === 0 ? (
                <p className="text-sm text-muted-foreground">Everyone already has the right roles.</p>
              ) : null}
              {server.roles.map((role) => (
                <div key={role.id} className="space-y-1 border-l-2 border-border pl-3 text-sm">
                  <p className="font-medium">@{role.name}</p>
                  <NameList label="gain it" names={role.gains} />
                  <NameList label="lose it" names={role.loses} destructive />
                </div>
              ))}
              <NameList label="get a new nickname" names={server.renames} />
            </div>
          ))}
        </div>
      )}

      {resync.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't start the sync</AlertTitle>
          <AlertDescription>{errorMessage(resync.error)}</AlertDescription>
        </Alert>
      ) : null}

      <DialogFooter>
        <Button variant="outline" onClick={onDone} disabled={resync.isPending}>
          Not now
        </Button>
        <Button
          loading={resync.isPending}
          disabled={preview.isFetching || preview.isError}
          onClick={() =>
            resync.mutate(
              servers.flatMap((server) => server.mappingIds),
              {
                onSuccess: () => {
                  toast({ title: "Sync started", variant: "success" });
                  onDone();
                }
              }
            )
          }
        >
          Sync now
        </Button>
      </DialogFooter>
    </Stack>
  );
}

function NameList({
  label,
  names,
  destructive
}: {
  label: string;
  names: string[];
  destructive?: boolean;
}) {
  if (names.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      <span className={destructive ? "font-medium text-destructive" : "font-medium text-foreground"}>
        {names.length} {label}:
      </span>{" "}
      {names.join(", ")}
    </p>
  );
}
