import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import type { StatusCheck } from "@open8/types";
import {
  Button,
  Card,
  ErrorState,
  Forbidden,
  LoadingState,
  PageHeader,
  Stack,
  StatusIndicator,
  type StatusTone
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { api } from "../../lib/api";
import { useCommunityContext } from "../communities/community-layout";

const parts: Record<StatusCheck["key"], { label: string; description: string }> = {
  database: { label: "Database", description: "Stores everything except images." },
  sign_in: { label: "Sign-in", description: "Signs members in with Roblox." },
  images: { label: "Image storage", description: "Logos, banners and photos." },
  discord: { label: "Discord bot", description: "Role sync, commands and notifications." },
  game_server: { label: "Game server", description: "Live ER:LC data for the CAD." },
  radio: { label: "Radio voice", description: "Voice channels." }
};

const states: Record<StatusCheck["status"], { label: string; tone: StatusTone }> = {
  ok: { label: "Working", tone: "online" },
  off: { label: "Turned off", tone: "offline" },
  not_set_up: { label: "Not set up", tone: "away" },
  error: { label: "Not working", tone: "error" },
  unreachable: { label: "Not answering", tone: "error" }
};

export function StatusPage() {
  const { viewer } = useCommunityContext();
  const query = useQuery({
    queryKey: ["community", "status"],
    queryFn: () => api.getStatus(),
    enabled: viewer.canUpdate
  });

  return (
    <Stack gap="lg">
      <PageHeader
        title="Status"
        actions={
          viewer.canUpdate ? (
            <Button variant="outline" onClick={() => query.refetch()} loading={query.isFetching}>
              Check again
            </Button>
          ) : null
        }
      />
      {!viewer.canUpdate ? (
        <Forbidden />
      ) : query.isPending ? (
        <LoadingState label="Checking every service…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <Card className="divide-y divide-border">
          {query.data.map((check) => (
            <StatusRow key={check.key} check={check} />
          ))}
        </Card>
      )}
    </Stack>
  );
}

function StatusRow({ check }: { check: StatusCheck }) {
  const part = parts[check.key];
  const state = states[check.status];
  return (
    <div className="flex items-start justify-between gap-4 px-5 py-4">
      <div className="min-w-0">
        <h2 className="font-sans text-sm font-semibold">{part.label}</h2>
        <p className="text-sm text-muted-foreground">{part.description}</p>
        <Fix check={check} />
      </div>
      <StatusIndicator tone={state.tone} label={state.label} className="shrink-0 font-normal" />
    </div>
  );
}

/** What to do about it. */
function Fix({ check }: { check: StatusCheck }) {
  const { viewer } = useCommunityContext();
  const { key, status, missing, message } = check;
  return (
    <>
      {message ? (
        <p className="mt-2 break-words text-sm">
          {message}{" "}
          {key === "game_server" && status === "not_set_up" && viewer.canManageIntegrations ? (
            <Link to="/settings/connections/game-server" className="underline underline-offset-4">
              Connect one
            </Link>
          ) : null}
        </p>
      ) : null}
      {missing.length > 0 ? (
        <p className="mt-2 break-words text-sm">
          Add{" "}
          {missing.map((name, index) => (
            <span key={name}>
              {index === 0 ? "" : index === missing.length - 1 ? " and " : ", "}
              <code>{name}</code>
            </span>
          ))}{" "}
          to your <code>.env</code> file, then run <code>docker compose up -d</code>.
        </p>
      ) : null}
    </>
  );
}
