import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Globe, MessageSquare, MonitorPlay } from "lucide-react";
import type { CommunityAccessMode } from "@open8/types";
import {
  cn,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CommunityCrest,
  DepartmentCrest,
  DescriptionList,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Stack,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { env } from "../../lib/env";
import { useDepartments } from "../../lib/departments";
import { useMembers } from "../../lib/members";
import { formatMonthYear } from "../../lib/format";
import { MemberAvatar } from "../members/member-avatar";
import { useCommunityContext } from "./community-layout";

/** An X (formerly Twitter) glyph — lucide dropped its Twitter icon, so inline the mark. */
function XMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.45-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z" />
    </svg>
  );
}

/** How many faces the overview shows before deferring to the roster. */
const MEMBER_FACES = 16;

const howPeopleJoin: Record<CommunityAccessMode, string> = {
  private: "Staff add members",
  application: "By application",
  public: "Anyone"
};

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function CommunityOverview() {
  const { community, counts, viewer } = useCommunityContext();

  // Each fetch is gated on the viewer's read permission (the backend would 403 an
  // unauthorized read).
  const departments = useDepartments({ enabled: viewer.canReadDepartments });
  const members = useMembers({ status: "active" }, { enabled: viewer.canReadMembers });

  const hasLists = viewer.canReadDepartments || viewer.canReadMembers;

  const iconClass = "size-4 text-muted-foreground";
  const socials = community.settings.socials ?? {};
  const links: { icon: ReactNode; label: string; href: string }[] = [
    community.discordInviteUrl && {
      icon: <MessageSquare aria-hidden className={iconClass} />,
      label: "Discord",
      href: community.discordInviteUrl
    },
    socials.website && { icon: <Globe aria-hidden className={iconClass} />, label: "Website", href: socials.website },
    socials.youtube && { icon: <MonitorPlay aria-hidden className={iconClass} />, label: "YouTube", href: socials.youtube },
    socials.twitter && { icon: <XMark className={iconClass} />, label: "X (Twitter)", href: socials.twitter }
  ].filter(Boolean) as { icon: ReactNode; label: string; href: string }[];

  const details = [
    community.erlcServerCode && {
      term: "ER:LC server code",
      description: <span className="text-callsign">{community.erlcServerCode}</span>
    },
    community.region && { term: "Region", description: community.region },
    { term: "Who can join", description: howPeopleJoin[community.accessMode] },
    { term: "Timezone", description: community.timezone.replaceAll("_", " ") }
  ].filter(Boolean) as { term: string; description: ReactNode }[];

  return (
    <Stack gap="lg">
      {community.bannerUrl ? (
        <img src={community.bannerUrl} alt="" className="h-28 w-full rounded-lg object-cover sm:h-40" />
      ) : null}

      <div className="flex flex-col gap-3">
        <PageHeader
          icon={
            <CommunityCrest
              name={community.name}
              logoUrl={community.logoUrl}
              className="size-14 rounded-lg text-2xl"
            />
          }
          title={community.name}
          description={[
            plural(counts.members, "member"),
            plural(counts.departments, "department"),
            `since ${formatMonthYear(community.createdAt)}`
          ].join(", ")}
          actions={
            <>
              {viewer.canUpdate ? (
                <Button asChild variant="ghost">
                  <Link to="/settings/community">Settings</Link>
                </Button>
              ) : null}
              {community.discordInviteUrl ? (
                <Button asChild variant="secondary">
                  <a href={community.discordInviteUrl} target="_blank" rel="noreferrer">
                    Join Discord
                  </a>
                </Button>
              ) : null}
              {viewer.canAccessCad ? (
                <Button asChild>
                  <a href={env.cadUrl}>Open CAD</a>
                </Button>
              ) : null}
            </>
          }
        />
        {community.description ? <p className="max-w-prose text-sm">{community.description}</p> : null}
      </div>

      <div className={cn("grid items-start gap-6", hasLists && "lg:grid-cols-[minmax(0,1fr)_20rem]")}>
        {hasLists ? (
          <Stack gap="lg">
            {viewer.canReadDepartments ? (
              <Section title="Departments" to="/departments">
                {departments.isPending ? (
                  <LoadingState label="Loading departments…" />
                ) : departments.isError ? (
                  <ErrorState
                    title="Couldn't load departments"
                    description={errorMessage(departments.error)}
                    onRetry={() => departments.refetch()}
                  />
                ) : departments.data.length === 0 ? (
                  <EmptyState title="No departments yet" />
                ) : (
                  <ul className="pb-2">
                    {departments.data.map((department) => (
                      <li key={department.id}>
                        <Link
                          to={`/departments/${department.slug}`}
                          className="flex items-center gap-3 px-5 py-2.5 outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        >
                          <DepartmentCrest department={department} />
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{department.name}</span>
                          <span className="shrink-0 text-sm text-muted-foreground">
                            {plural(department.memberCount, "member")}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            ) : null}

            {viewer.canReadMembers ? (
              <Section title="Members" to="/members">
                {members.isPending ? (
                  <LoadingState label="Loading members…" />
                ) : members.isError ? (
                  <ErrorState
                    title="Couldn't load members"
                    description={errorMessage(members.error)}
                    onRetry={() => members.refetch()}
                  />
                ) : members.data.length === 0 ? (
                  <EmptyState title="No active members" />
                ) : (
                  <div className="flex flex-wrap items-center gap-2 px-5 pb-5">
                    {members.data.slice(0, MEMBER_FACES).map((member) => {
                      const name =
                        member.displayName ??
                        member.account.displayName ??
                        member.account.robloxUsername ??
                        "Member";
                      const username = member.robloxUsername ?? member.account.robloxUsername;
                      return (
                        <Tooltip key={member.id}>
                          <TooltipTrigger asChild>
                            <Link
                              to={`/members/${member.slug}`}
                              aria-label={username ? `${name} (@${username})` : name}
                              className="rounded-full outline-none ring-offset-2 ring-offset-background hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <MemberAvatar account={member.account} name={name} />
                            </Link>
                          </TooltipTrigger>
                          <TooltipContent>
                            <span className="block">{name}</span>
                            {username ? <span className="block opacity-70">@{username}</span> : null}
                          </TooltipContent>
                        </Tooltip>
                      );
                    })}
                    {members.data.length > MEMBER_FACES ? (
                      <span className="ml-1 text-sm text-muted-foreground">
                        and {members.data.length - MEMBER_FACES} more
                      </span>
                    ) : null}
                  </div>
                )}
              </Section>
            ) : null}
          </Stack>
        ) : null}

        <Stack gap="lg">
          <Card>
            <CardHeader>
              <CardTitle>Server</CardTitle>
            </CardHeader>
            <CardContent>
              <DescriptionList columns={1} items={details} />
            </CardContent>
          </Card>

          {links.length > 0 ? (
            <Card className="pb-2">
              <CardHeader className="pb-2">
                <CardTitle>Links</CardTitle>
              </CardHeader>
              {links.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-3 px-5 py-2.5 text-sm outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {link.icon}
                  {link.label}
                </a>
              ))}
            </Card>
          ) : null}
        </Stack>
      </div>
    </Stack>
  );
}

function Section({ title, to, children }: { title: string; to: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex-row items-baseline justify-between gap-4 pb-3">
        <CardTitle>{title}</CardTitle>
        <Link
          to={to}
          aria-label={`View all ${title.toLowerCase()}`}
          className="rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          View all
        </Link>
      </CardHeader>
      {children}
    </Card>
  );
}
