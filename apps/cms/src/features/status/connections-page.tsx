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

import { useCommunityContext } from "../communities/community-layout";
import { Restart, Settings, SetupGuide } from "./setup-guide";
import { useStatus } from "./use-status";

const services: Record<StatusCheck["key"], { name: string; does: string; page?: string }> = {
  sign_in: { name: "Roblox sign-in", does: "How everyone signs in." },
  discord: {
    name: "Discord",
    does: "Gives people their roles and posts announcements.",
    page: "/settings/connections/discord"
  },
  game_server: {
    name: "Game server",
    does: "Shows the CAD who's in the game, and 911 calls.",
    page: "/settings/connections/game-server"
  },
  radio: { name: "Voice", does: "Lets people talk on the Radio." },
  images: { name: "Image storage", does: "Keeps logos, banners and photos." }
};

const states: Record<StatusCheck["status"], { label: string; tone: StatusTone }> = {
  ok: { label: "Connected", tone: "online" },
  off: { label: "Turned off", tone: "offline" },
  not_set_up: { label: "Not set up", tone: "away" },
  error: { label: "Not working", tone: "error" },
  unreachable: { label: "Not answering", tone: "error" }
};

/** Everything the site relies on, and what to do about whatever isn't connected. */
export function ConnectionsPage() {
  const { viewer } = useCommunityContext();
  const allowed = viewer.canUpdate || viewer.canManageDiscord || viewer.canManageIntegrations;
  const query = useStatus({ enabled: allowed });

  return (
    <Stack gap="lg" className="max-w-3xl">
      <PageHeader
        title="Connections"
        actions={
          allowed ? (
            <Button variant="outline" onClick={() => query.refetch()} loading={query.isFetching}>
              Check again
            </Button>
          ) : null
        }
      />
      {!allowed ? (
        <Forbidden />
      ) : query.isPending ? (
        <LoadingState label="Checking every connection…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {query.data.map((check) => (
              <Connection key={check.key} check={check} />
            ))}
          </ul>
        </Card>
      )}
    </Stack>
  );
}

function Connection({ check }: { check: StatusCheck }) {
  const { name, does, page } = services[check.key];
  const state = states[check.status];
  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3">
            <h2 className="font-sans text-sm font-semibold">{name}</h2>
            <StatusIndicator tone={state.tone} label={state.label} className="font-normal" />
          </div>
          <p className="text-sm text-muted-foreground">{does}</p>
        </div>
        {page ? (
          <Button asChild variant="outline" size="sm" className="shrink-0">
            <Link to={page}>
              {check.status === "not_set_up" ? "Set up" : "Manage"}
              <span className="sr-only"> {name}</span>
            </Link>
          </Button>
        ) : null}
      </div>
      <Fix check={check} />
    </li>
  );
}

/** What to do about it. A connection with a page of its own explains the setup there. */
function Fix({ check }: { check: StatusCheck }) {
  const { viewer } = useCommunityContext();

  if (check.status === "off") {
    return (
      <p className="text-sm">
        The {check.key === "radio" ? "Radio" : "CAD"} is turned off.{" "}
        {viewer.canUpdate ? (
          <Link
            to="/settings/community"
            className="rounded-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Turn it on
          </Link>
        ) : null}
      </p>
    );
  }

  if (check.message) {
    // Only problems with a setting on the server need a restart.
    const namesSetting = /\b[A-Z0-9]+_[A-Z_]+\b/.test(check.message);
    return (
      <p className="max-w-prose break-words text-sm">
        {check.message}
        {namesSetting ? (
          <>
            {" "}
            It's in the <code>.env</code> file on your server. <Restart />
          </>
        ) : null}
      </p>
    );
  }

  if (check.missing.length === 0) return null;
  return services[check.key].page ? (
    <p className="break-words text-sm">
      Still missing: <Settings names={check.missing} />.
    </p>
  ) : (
    <SetupGuide check={check} />
  );
}
