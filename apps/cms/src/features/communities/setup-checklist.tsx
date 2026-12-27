import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import type { CommunityAccessMode, HomeSummary, SetupChecklist, StatusCheck } from "@open8/types";
import { errorMessage } from "@open8/api-client";
import { Button, Card, cn, useToast } from "@open8/ui";

import { api } from "../../lib/api";
import { useUpdateCommunity } from "../../lib/communities";
import { env } from "../../lib/env";
import { useCommunityContext } from "./community-layout";
import { Section } from "./home-section";

const sharing: Record<CommunityAccessMode, string> = {
  application: "Share this address in your Discord. People can sign in and apply right away.",
  public: "Share this address in your Discord. People can sign in and join right away.",
  private: "Send your members this address. Only people you add can get in."
};

/** The site's address, ready to be shared. */
export function LiveBanner() {
  const { community } = useCommunityContext();
  const { toast } = useToast();
  const { host, origin } = window.location;

  function copy() {
    navigator.clipboard.writeText(origin).then(
      () => toast({ title: "Link copied", variant: "success" }),
      () => toast({ title: "Couldn't copy the link", description: origin, variant: "destructive" })
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-lg bg-primary p-5 text-primary-foreground sm:px-[30px] sm:py-6">
      <div className="min-w-0 flex-1 basis-72">
        <h1 className="break-words text-[26px] font-bold leading-8 sm:text-[30px] sm:leading-9">
          {community.name} is live
        </h1>
        <p className="mt-1 text-sm">{sharing[community.accessMode]}</p>
      </div>
      <div className="flex min-w-0 max-w-full items-center gap-3">
        <span className="min-w-0 truncate rounded bg-primary-foreground/15 px-3.5 py-2 text-sm font-semibold">
          {host}
        </span>
        <Button
          onClick={copy}
          className="shrink-0 bg-primary-foreground text-primary hover:bg-primary-foreground/90"
        >
          Copy link
        </Button>
      </div>
    </div>
  );
}

interface Step {
  key: keyof SetupChecklist;
  title: string;
  text: string;
  /** Where to do it. Left out for people who may not. */
  action?: { label: string; to?: string; href?: string };
  /** The service it can't be done without, and what to say while that isn't working. */
  needs?: { service: StatusCheck["key"]; problem: string };
}

/** It fails or was never configured, as opposed to working but not connected to anything yet. */
const isBroken = ({ status, missing }: StatusCheck) =>
  status === "error" || status === "unreachable" || (status === "not_set_up" && missing.length > 0);

/** The first steps of a new site. Each ticks itself from what's really there. */
export function SetupChecklistSection({
  checklist,
  callsign
}: {
  checklist: SetupChecklist;
  callsign: HomeSummary["me"]["departments"][number]["callsign"];
}) {
  const { viewer } = useCommunityContext();
  const { toast } = useToast();
  const update = useUpdateCommunity();
  const status = useQuery({ queryKey: ["community", "status"], queryFn: () => api.getStatus() });

  const steps: Step[] = [
    {
      key: "departments",
      title: checklist.departments ? "Departments and ranks" : "Add your departments",
      text: "Police, fire, dispatch: whatever you run.",
      action: viewer.canManageDepartments ? { label: "Add departments", to: "/departments" } : undefined
    },
    {
      key: "members",
      title: "Get your first member",
      text: "Nobody has joined yet. Send a link, or add people by Roblox name.",
      action: viewer.canManageMembers ? { label: "Add members", to: "/add-members" } : undefined
    },
    {
      key: "discord",
      title: "Connect Discord",
      text: "Ranks give people their Discord roles.",
      action: viewer.canManageDiscord
        ? { label: "Connect", to: "/settings/connections/discord" }
        : undefined,
      needs: { service: "discord", problem: "The Discord bot isn't working yet." }
    },
    {
      key: "gameServer",
      title: "Connect your ER:LC server",
      text: "Shows who's in game, where they are, and 911 calls.",
      action: viewer.canManageIntegrations
        ? { label: "Connect", to: "/settings/connections/game-server" }
        : undefined,
      needs: { service: "game_server", problem: "The game server connection isn't working." }
    },
    {
      key: "onDuty",
      title: "Go on duty in the CAD",
      text: callsign ? `Your callsign is ${callsign}.` : "Pick a callsign and set yourself available.",
      action: viewer.canAccessCad ? { label: "Open CAD", href: env.cadUrl } : undefined
    },
    {
      key: "radio",
      title: "Test the radio",
      text: "Join a channel and say something.",
      action: viewer.canAccessRadio ? { label: "Open Radio", href: env.radioUrl } : undefined,
      needs: { service: "radio", problem: "The voice server isn't working yet." }
    }
  ];

  const rows = steps
    .filter(({ key }) => checklist[key] !== undefined)
    .map((step) => {
      const { needs } = step;
      const broken =
        !checklist[step.key] &&
        needs !== undefined &&
        status.data?.some((check) => check.key === needs.service && isBroken(check));
      return broken
        ? { ...step, broken, text: needs.problem, action: { label: "See why", to: "/settings/connections" } }
        : { ...step, broken: false };
    });
  const next = rows.find((step) => !checklist[step.key] && step.action && !step.broken);

  function hide() {
    update.mutate(
      { settings: { setupChecklistHidden: true } },
      { onError: (error) => toast({ title: errorMessage(error), variant: "destructive" }) }
    );
  }

  return (
    <Section
      title="Get ready for your first session"
      action={
        <Button variant="ghost" size="sm" className="-my-1" loading={update.isPending} onClick={hide}>
          Hide this list
        </Button>
      }
    >
      <Card>
        <ul className="divide-y divide-border">
          {rows.map(({ key, title, text, action, broken }) => (
            <StepRow
              key={key}
              title={title}
              text={text}
              done={checklist[key]}
              warn={broken}
              action={action ? <StepAction {...action} primary={key === next?.key} label={action.label} /> : null}
            />
          ))}
        </ul>
      </Card>
    </Section>
  );
}

function StepAction({
  label,
  to,
  href,
  primary
}: NonNullable<Step["action"]> & { primary: boolean }) {
  return (
    <Button asChild size="sm" variant={primary ? "primary" : "secondary"}>
      {to ? <Link to={to}>{label}</Link> : <a href={href}>{label}</a>}
    </Button>
  );
}

/** One thing to do. `done` is left out in lists that only hold open steps. */
export function StepRow({
  title,
  text,
  done,
  warn = false,
  action
}: {
  title: ReactNode;
  text: string;
  done?: boolean;
  warn?: boolean;
  action: ReactNode;
}) {
  return (
    <li className="flex items-center gap-4 px-5 py-3">
      {done === undefined ? null : done ? (
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success text-success-foreground">
          <Check aria-hidden className="size-3.5" strokeWidth={3.5} />
        </span>
      ) : (
        <span aria-hidden className="size-5 shrink-0 rounded-full border-2 border-input" />
      )}
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className={cn("min-w-0 flex-1", !done && "basis-52")}>
          <p className={cn("text-sm", done ? "text-muted-foreground" : "font-semibold")}>
            {title}
            {done ? <span className="sr-only"> (done)</span> : null}
          </p>
          {done ? null : (
            <p className={cn("text-[13px] leading-[18px]", warn ? "text-warning" : "text-muted-foreground")}>
              {text}
            </p>
          )}
        </div>
        {done ? null : action}
      </div>
    </li>
  );
}
