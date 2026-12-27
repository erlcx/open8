import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  ExternalLink,
  Globe,
  MessageSquare,
  MonitorPlay,
  Radio,
  Settings,
  Users
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DescriptionList,
  EmptyState,
  EntityIcon,
  ErrorState,
  Grid,
  LoadingState,
  PageHeader,
  Rule,
  Stack,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from "@openten8/ui";
import { errorMessage } from "@openten8/api-client";

import { env } from "../../lib/env";
import { useDepartments } from "../../lib/departments";
import { useMembers } from "../../lib/members";
import { formatMonthYear } from "../../lib/format";
import { MemberAvatar } from "../members/member-avatar";
import { useCommunityContext } from "./community-layout";
import { communityAccessModeLabels as accessModeLabel } from "@openten8/types";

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

export function CommunityOverview() {
  const { community, counts, viewer } = useCommunityContext();

  // Each fetch is gated on the viewer's read permission (the backend would 403 an
  // unauthorized read).
  const departments = useDepartments({ enabled: viewer.canReadDepartments });
  const members = useMembers({ status: "active" }, { enabled: viewer.canReadMembers });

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

  return (
    <Stack gap="lg">
      {community.bannerUrl ? (
        <div className="h-28 w-full overflow-hidden border border-border sm:h-40">
          <img src={community.bannerUrl} alt="" className="size-full object-cover" />
        </div>
      ) : null}

      {/* The same opening statement every other screen in the suite makes. */}
      <PageHeader
        title={
          <span className="flex min-w-0 items-center gap-3">
            <EntityIcon src={community.logoUrl} alt={community.name} className="size-12 shrink-0" />
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              {community.name}
              {community.shortName ? <Badge variant="neutral">{community.shortName}</Badge> : null}
              <Badge variant="outline">{accessModeLabel[community.accessMode]}</Badge>
            </span>
          </span>
        }
        description={community.description ?? undefined}
        actions={
          <>
            {community.discordInviteUrl ? (
              <Button asChild size="sm">
                <a href={community.discordInviteUrl} target="_blank" rel="noreferrer">
                  <MessageSquare aria-hidden />
                  Join Discord
                </a>
              </Button>
            ) : null}
            {viewer.canAccessCad ? (
              <Button asChild size="sm" variant="secondary">
                <a href={env.cadUrl}>
                  <Radio aria-hidden />
                  Open CAD
                </a>
              </Button>
            ) : null}
            {viewer.canUpdate ? (
              <Button asChild size="sm" variant="outline">
                <Link to="/settings">
                  <Settings aria-hidden />
                  Settings
                </Link>
              </Button>
            ) : null}
          </>
        }
      >
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Users aria-hidden className="size-4" />
            <span className="font-semibold tabular-nums text-foreground">
              {counts.members}
            </span>
            {counts.members === 1 ? "member" : "members"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Building2 aria-hidden className="size-4" />
            <span className="font-semibold tabular-nums text-foreground">
              {counts.departments}
            </span>
            {counts.departments === 1 ? "department" : "departments"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays aria-hidden className="size-4" />
            Est. {formatMonthYear(community.createdAt)}
          </span>
        </div>
      </PageHeader>

      {/* Departments */}
      {viewer.canReadDepartments ? (
        <Rule
          label={
            <span className="flex items-center justify-between gap-2">
              Departments
              <Link
                to="/departments"
                className="inline-flex items-center gap-1 text-sm normal-case tracking-normal text-primary hover:underline"
              >
                View all <ArrowRight aria-hidden className="size-3.5" />
              </Link>
            </span>
          }
        >
          <div className="mt-3">
          {departments.isPending ? (
            <LoadingState label="Loading departments…" />
          ) : departments.isError ? (
            <ErrorState
              title="Couldn't load departments"
              description={errorMessage(departments.error)}
              onRetry={() => departments.refetch()}
            />
          ) : departments.data.length === 0 ? (
            <EmptyState
              icon={<Building2 aria-hidden />}
              title="No departments yet"
              description="Departments organize members into rank ladders. Create one to get started."
            />
          ) : (
            <Grid minColumnWidth="16rem">
              {departments.data.map((department) => (
                <Link
                  key={department.id}
                  to={`/departments/${department.slug}`}
                  className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Card interactive className="flex h-full items-center gap-3 p-4">
                    <EntityIcon
                      src={department.iconUrl}
                      alt={department.name}
                      className="size-10"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium text-foreground">
                          {department.name}
                        </span>
                        {department.shortName ? (
                          <Badge variant="neutral">{department.shortName}</Badge>
                        ) : null}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {department.memberCount}{" "}
                        {department.memberCount === 1 ? "member" : "members"}
                      </p>
                    </div>
                  </Card>
                </Link>
              ))}
            </Grid>
          )}
          </div>
        </Rule>
      ) : null}

      {/* Members */}
      {viewer.canReadMembers ? (
        <Rule
          label={
            <span className="flex items-center justify-between gap-2">
              Members
              <Link
                to="/members"
                className="inline-flex items-center gap-1 text-sm normal-case tracking-normal text-primary hover:underline"
              >
                View all <ArrowRight aria-hidden className="size-3.5" />
              </Link>
            </span>
          }
        >
          <div className="mt-3">
          {members.isPending ? (
            <LoadingState label="Loading members…" />
          ) : members.isError ? (
            <ErrorState
              title="Couldn't load members"
              description={errorMessage(members.error)}
              onRetry={() => members.refetch()}
            />
          ) : members.data.length === 0 ? (
            <EmptyState
              icon={<Users aria-hidden />}
              title="No active members"
              description="Active members will appear here once people join."
            />
          ) : (
            /*
              These were a wall of anonymous faces: the roster row behind each one
              carries a name, a username, and a link, and none of it was reachable.
              Each avatar is now the member's own page, named on hover and focus.
            */
            <div className="flex flex-wrap items-center gap-1.5">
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
                        className="rounded-full outline-none ring-offset-2 ring-offset-background transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring"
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
                <Link
                  to="/members"
                  className="ml-1 text-sm text-muted-foreground hover:text-foreground hover:underline"
                >
                  +{members.data.length - MEMBER_FACES} more
                </Link>
              ) : null}
            </div>
          )}
          </div>
        </Rule>
      ) : null}

      {/* Connect + server details */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Connect</CardTitle>
          </CardHeader>
          <CardContent>
            {links.length === 0 ? (
              <p className="text-sm text-muted-foreground">No links added yet.</p>
            ) : (
              <div className="-mx-2 flex flex-col">
                {links.map((link) => (
                  <a
                    key={link.label}
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-3 rounded-md px-2 py-2 text-sm transition-colors hover:bg-accent"
                  >
                    <span className="flex items-center gap-2 text-foreground">
                      {link.icon}
                      {link.label}
                    </span>
                    <ExternalLink aria-hidden className="size-3.5 text-muted-foreground" />
                  </a>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Server details</CardTitle>
          </CardHeader>
          <CardContent>
            <DescriptionList
              columns={1}
              items={[
                {
                  term: "ER:LC server code",
                  description: community.erlcServerCode ? (
                    <span className="font-mono">{community.erlcServerCode}</span>
                  ) : (
                    "—"
                  )
                },
                { term: "Region", description: community.region ?? "—" },
                { term: "Timezone", description: community.timezone }
              ]}
            />
          </CardContent>
        </Card>
      </div>
    </Stack>
  );
}
