import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import type { StatusCheck } from "@open8/types";
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Forbidden,
  LoadingState,
  PageHeader,
  Stack,
  type BadgeProps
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

const badges: Record<StatusCheck["status"], { label: string; variant: BadgeProps["variant"] }> = {
  ok: { label: "Working", variant: "success" },
  off: { label: "Turned off", variant: "neutral" },
  not_set_up: { label: "Not set up", variant: "warning" },
  error: { label: "Not working", variant: "destructive" },
  unreachable: { label: "Unreachable", variant: "destructive" }
};

export function StatusPage() {
  const { community, viewer } = useCommunityContext();
  const query = useQuery({
    queryKey: ["community", "status"],
    queryFn: () => api.getStatus(),
    enabled: viewer.canUpdate
  });

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Status"
        actions={
          viewer.canUpdate ? (
            <Button variant="outline" onClick={() => query.refetch()} loading={query.isFetching}>
              <RefreshCw aria-hidden />
              Check again
            </Button>
          ) : null
        }
      />
      {!viewer.canUpdate ? (
        <Forbidden requiredPermission="cms.community.update" />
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
  const badge = badges[check.status];
  return (
    <div className="flex items-start justify-between gap-4 p-5">
      <div className="min-w-0">
        <h2 className="text-sm font-medium">{part.label}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{part.description}</p>
        <Fix check={check} />
      </div>
      <Badge variant={badge.variant} className="shrink-0">
        {badge.label}
      </Badge>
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
            <Link to="/integrations" className="underline underline-offset-4">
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
              <code className="font-mono text-xs">{name}</code>
            </span>
          ))}{" "}
          to your .env file, then restart.
        </p>
      ) : null}
    </>
  );
}
