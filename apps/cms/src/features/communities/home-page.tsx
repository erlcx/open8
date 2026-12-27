import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import type { HomeSummary } from "@open8/types";
import { errorMessage } from "@open8/api-client";
import {
  Button,
  Card,
  cn,
  DepartmentCrest,
  ErrorState,
  LoadingState,
  PageHeader,
  Stack
} from "@open8/ui";

import { Markdown, withoutTitle } from "../../components/markdown";
import { useAnnouncements } from "../../lib/announcements";
import type { AnnouncementListItem, CommunityRecord } from "../../lib/api";
import { useApplyForms, useMyApplications } from "../../lib/applications";
import { useDepartments } from "../../lib/departments";
import { linkDiscord, useDiscordLinkResult } from "../../lib/discord-link";
import { env } from "../../lib/env";
import { formatDate, formatDay } from "../../lib/format";
import { useHome } from "../../lib/home";
import { weekInOneLine } from "../activity/week-hours";
import { isResponseInFlight } from "../applications/application-meta";
import { useCommunityContext } from "./community-layout";
import { Section, SeeAll } from "./home-section";
import { IdCard } from "./id-card";
import { LiveBanner, SetupChecklistSection, StepRow } from "./setup-checklist";

/** How many announcements Home shows before leaving the rest to their own page. */
const LATEST = 3;
/** Longer texts are cut off. */
const LONG_TEXT = 500;

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

export function HomePage() {
  const { community, viewer } = useCommunityContext();
  const home = useHome();
  useDiscordLinkResult();

  if (home.isPending) return <LoadingState label="Loading…" />;
  if (home.isError) {
    return <ErrorState description={errorMessage(home.error)} onRetry={() => home.refetch()} />;
  }
  const { me, checklist, applicationsWaiting, leaveWaiting, appealsWaiting } = home.data;
  const waiting = [
    {
      count: applicationsWaiting,
      noun: "application",
      rest: "waiting for a decision",
      text: "They hear back once someone decides.",
      to: "/applications"
    },
    {
      count: leaveWaiting,
      noun: "leave request",
      rest: "waiting for an answer",
      text: "Until then their hours still count.",
      to: "/leave"
    },
    {
      count: appealsWaiting,
      noun: "appeal",
      rest: "waiting for an answer",
      text: "From people who don't agree with a warning.",
      to: "/warnings"
    }
  ].filter(({ count }) => count > 0);

  return (
    <Stack gap="xl">
      {checklist ? (
        <LiveBanner />
      ) : (
        <div className="flex flex-col gap-6">
          {community.bannerUrl ? (
            <img src={community.bannerUrl} alt="" className="h-28 w-full rounded-lg object-cover sm:h-40" />
          ) : null}
          <PageHeader
            title={community.name}
            description={community.description}
            actions={
              viewer.canAccessCad || viewer.canAccessRadio ? (
                <>
                  {viewer.canAccessRadio ? (
                    <Button asChild variant={viewer.canAccessCad ? "secondary" : "primary"}>
                      <a href={env.radioUrl}>Open Radio</a>
                    </Button>
                  ) : null}
                  {viewer.canAccessCad ? (
                    <Button asChild>
                      <a href={env.cadUrl}>Open CAD</a>
                    </Button>
                  ) : null}
                </>
              ) : null
            }
          />
        </div>
      )}

      {/* Your own card comes first on a phone, and beside the rest on a wide screen. */}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 lg:col-start-2">
          <Section title="You" action={<SeeAll to="/standing">Your standing</SeeAll>}>
            <IdCard {...me} />
            <OwnWeek home={home.data} />
          </Section>
        </div>
        <Stack gap="xl" className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          {waiting.length > 0 ? (
            <Card>
              <ul className="divide-y divide-border">
                {waiting.map(({ count, noun, rest, text, to }) => (
                  <StepRow
                    key={to}
                    title={`${plural(count, noun)} ${rest}`}
                    text={text}
                    action={
                      <Button asChild size="sm" variant="secondary">
                        <Link to={to}>Review</Link>
                      </Button>
                    }
                  />
                ))}
              </ul>
            </Card>
          ) : null}
          {checklist ? (
            <SetupChecklistSection
              checklist={checklist}
              callsign={me.departments.find(({ callsign }) => callsign)?.callsign ?? null}
            />
          ) : (
            <NextSteps home={home.data} />
          )}
          <LatestAnnouncements quietWhenEmpty={checklist !== null} />
        </Stack>
        <Stack gap="xl" className="min-w-0 lg:col-start-2">
          {viewer.canReadDepartments ? <Departments /> : null}
          <ServerDetails community={community} />
        </Stack>
      </div>
    </Stack>
  );
}

/** The reader's hours this week, their leave and their warnings. Nothing when none applies. */
function OwnWeek({ home: { week, onLeaveUntil, ownWarnings } }: { home: HomeSummary }) {
  if (!week && !onLeaveUntil && !ownWarnings) return null;
  return (
    <Link
      to="/standing"
      className="mt-3 block rounded-lg bg-card px-5 py-3 text-sm outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
    >
      {week ? <span className="block">{weekInOneLine(week)}</span> : null}
      {onLeaveUntil ? (
        <span className="block text-muted-foreground">On leave until {formatDay(onLeaveUntil)}</span>
      ) : null}
      {ownWarnings > 0 ? (
        <span className="block text-warning">
          You have {ownWarnings === 1 ? "a warning" : `${ownWarnings} warnings`}
        </span>
      ) : null}
    </Link>
  );
}

/** What a member could still do to settle in. Gone once there's nothing left. */
function NextSteps({ home: { me, discordConnected } }: { home: HomeSummary }) {
  const { community } = useCommunityContext();
  const forms = useApplyForms();
  const applications = useMyApplications();
  // Wait for both, so that steps don't appear one by one.
  if (forms.isPending || applications.isPending) return null;

  const waiting = applications.data?.find(({ status }) => isResponseInFlight(status));
  const steps: { title: string; text: string; action: ReactNode }[] = [];
  if (waiting) {
    steps.push({
      title: waiting.form.title,
      text:
        waiting.status === "interview"
          ? "Staff want to talk to you about your application."
          : "Your application is in. Staff haven't decided yet.",
      action: <Link to="/apply">See your application</Link>
    });
  } else if (me.departments.length === 0 && forms.data && forms.data.forms.length > 0) {
    steps.push({
      title: "Apply to a department",
      text: `Open now: ${new Intl.ListFormat("en").format(
        forms.data.forms.map(({ targetDepartment, title }) => targetDepartment?.name ?? title)
      )}.`,
      action: <Link to="/apply">Apply</Link>
    });
  }
  if (discordConnected && !me.discordUsername) {
    steps.push({
      title: "Link Discord",
      text: "You get the Discord roles for your ranks and departments.",
      action: (
        <button type="button" onClick={linkDiscord}>
          Link Discord
        </button>
      )
    });
  }
  if (community.cadEnabled && !me.hasCharacter) {
    steps.push({
      title: "Create a character",
      text: "Who you are in game when you play a civilian.",
      action: <Link to="/characters">Create a character</Link>
    });
  }
  if (steps.length === 0) return null;

  return (
    <Section title="Next steps">
      <Card>
        <ul className="divide-y divide-border">
          {steps.map(({ action, ...step }) => (
            <StepRow
              key={step.title}
              {...step}
              action={
                <Button asChild size="sm" variant="secondary">
                  {action}
                </Button>
              }
            />
          ))}
        </ul>
      </Card>
    </Section>
  );
}

function LatestAnnouncements({ quietWhenEmpty }: { quietWhenEmpty: boolean }) {
  const query = useAnnouncements();
  const latest = (query.data ?? []).filter(({ status }) => status === "published").slice(0, LATEST);
  if (query.isPending || (latest.length === 0 && quietWhenEmpty && !query.isError)) return null;

  return (
    <Section
      title="Announcements"
      action={latest.length > 0 ? <SeeAll to="/announcements">See all</SeeAll> : null}
    >
      {query.isError ? (
        <ErrorState
          title="Couldn't load announcements"
          description={errorMessage(query.error)}
          onRetry={() => query.refetch()}
        />
      ) : latest.length === 0 ? (
        <Card className="px-5 py-4 text-sm text-muted-foreground">Nothing has been announced yet.</Card>
      ) : (
        <Card className="divide-y divide-border">
          {latest.map((announcement) => (
            <Announcement key={announcement.id} announcement={announcement} />
          ))}
        </Card>
      )}
    </Section>
  );
}

function Announcement({ announcement }: { announcement: AnnouncementListItem }) {
  const { slug, title, summary, publishedAt, createdBy } = announcement;
  const body = withoutTitle(announcement.body, title);
  const long = body.length > LONG_TEXT;

  return (
    <article className="p-5">
      <h3 className="text-[17px] font-semibold leading-6">
        <Link
          to={`/announcements/${slug}`}
          className="rounded-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {title}
        </Link>
      </h3>
      <p className="text-[13px] text-muted-foreground">
        {[formatDate(publishedAt), createdBy?.displayName].filter(Boolean).join(", ")}
      </p>
      {body.trim() ? (
        <div className={cn("mt-3 max-w-prose", long && "max-h-[182px] overflow-hidden")}>
          <Markdown>{body}</Markdown>
        </div>
      ) : summary ? (
        <p className="mt-3 max-w-prose">{summary}</p>
      ) : null}
      {long ? (
        <p className="mt-2 text-sm">
          <SeeAll to={`/announcements/${slug}`}>Read the rest</SeeAll>
        </p>
      ) : null}
    </article>
  );
}

function Departments() {
  const departments = useDepartments();
  if (!departments.data?.length) return null;
  return (
    <Section title="Departments">
      <Card>
        <ul className="divide-y divide-border">
          {departments.data.map((department) => (
            <li key={department.id}>
              <Link
                to={`/departments/${department.slug}`}
                className="flex items-center gap-4 px-5 py-3 outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <DepartmentCrest department={department} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{department.name}</span>
                <span className="shrink-0 text-sm text-muted-foreground">
                  {department.memberCount === 0 ? "No members" : plural(department.memberCount, "member")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </Section>
  );
}

/** How to find the community elsewhere: in game, on Discord, on the web. */
function ServerDetails({ community }: { community: CommunityRecord }) {
  const { website, youtube, twitter } = community.settings.socials ?? {};
  const links = [
    { label: "Discord", href: community.discordInviteUrl },
    { label: "Website", href: website },
    { label: "YouTube", href: youtube },
    { label: "X (Twitter)", href: twitter }
  ].filter(({ href }) => href);
  if (links.length === 0 && !community.erlcServerCode) return null;

  return (
    <Section title="Find us">
      <Card className="divide-y divide-border text-sm">
        {community.erlcServerCode ? (
          <p className="flex justify-between gap-4 px-5 py-3">
            <span className="text-muted-foreground">ER:LC server code</span>
            <span className="text-callsign min-w-0 break-words">{community.erlcServerCode}</span>
          </p>
        ) : null}
        {links.map(({ label, href }) => (
          <a
            key={label}
            href={href!}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-4 px-5 py-3 font-semibold outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {label}
            <ExternalLink aria-hidden className="size-4 text-muted-foreground" />
          </a>
        ))}
      </Card>
    </Section>
  );
}
