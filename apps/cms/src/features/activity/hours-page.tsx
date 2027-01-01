import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import {
  Button,
  Card,
  DepartmentPlate,
  EmptyState,
  ErrorState,
  Forbidden,
  IconButton,
  Input,
  LoadingState,
  PageHeader,
  PersonAvatar,
  SegmentedControl,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@open8/ui";
import { errorMessage } from "@open8/api-client";
import { useSearchParamState } from "@open8/app-shell";
import type { HoursWeek } from "@open8/types";

import { MemberLink } from "../../components/member-link";
import { useHours } from "../../lib/activity";
import { downloadCsv } from "../../lib/csv";
import { addDays, today } from "../../lib/days";
import { formatDay, formatDays } from "../../lib/format";
import { useCommunityContext } from "../communities/community-layout";
import { MembersNav } from "../members/members-nav";
import { CorrectHoursDialog, type HoursToCorrect } from "./correct-hours-dialog";
import { hoursCsv } from "./hours-csv";
import { WeekHours } from "./week-hours";

type Row = HoursWeek["members"][number];

const ALL = "all";

/** Everyone's duty hours, a week at a time. Whoever is behind comes first. */
export function HoursPage() {
  const { community, viewer } = useCommunityContext();
  const now = today(community.timezone);
  const [param, setWeek] = useSearchParamState("week", "");
  const week = /^\d{4}-\d{2}-\d{2}$/.test(param) && param <= now ? param : undefined;
  const query = useHours(week, { enabled: viewer.canManageActivity });
  const [search, setSearch] = useSearchParamState("q", "", { replace: true });
  const [department, setDepartment] = useSearchParamState("department", ALL, { replace: true });
  const [show, setShow] = useSearchParamState("show", ALL, { replace: true });
  const [correcting, setCorrecting] = useState<HoursToCorrect | null>(null);

  const everyone = query.data?.members;
  const departments = useMemo(() => {
    const found = new Map((everyone ?? []).flatMap((row) => row.departments).map((entry) => [entry.id, entry]));
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [everyone]);
  const filteredTo = departments.find((entry) => (entry.shortName ?? entry.id) === department)?.id;

  if (!viewer.canManageActivity) {
    return (
      <Forbidden
        requiredPermission="cms.activity.manage"
        description="You don't have permission to see everyone's hours. Your own are under Your standing."
      />
    );
  }

  const needle = search.trim().toLowerCase();
  const matching = (everyone ?? [])
    .filter((row) => !filteredTo || row.departments.some(({ id }) => id === filteredTo))
    .filter((row) => !needle || row.member.name.toLowerCase().includes(needle));
  const behind = matching.filter((row) => row.week.behind);
  const rows = (show === "behind" ? behind : matching).slice().sort(byShortfall);

  return (
    <Stack gap="lg">
      <PageHeader
        title="Hours"
        actions={
          <>
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Rosa Lindgren"
              className="w-full sm:w-60"
              aria-label="Search by name"
            />
            {departments.length > 1 ? (
              <Select value={filteredTo ? department : ALL} onValueChange={setDepartment}>
                <SelectTrigger className="w-44" aria-label="Department">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-w-none">
                  <SelectItem value={ALL}>All departments</SelectItem>
                  {departments.map((entry) => (
                    <SelectItem key={entry.id} value={entry.shortName ?? entry.id}>
                      {entry.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </>
        }
      />
      <MembersNav view="hours" />

      {query.isPending ? (
        <LoadingState label="Loading hours…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <IconButton label="Week before" onClick={() => setWeek(addDays(query.data.startsOn, -7))}>
                <ChevronLeft />
              </IconButton>
              <h2 aria-live="polite" className="min-w-32 text-center text-[17px] font-semibold leading-6">
                {formatDays(query.data.startsOn, query.data.endsOn)}
              </h2>
              <IconButton
                label="Week after"
                disabled={query.data.isCurrent}
                onClick={() => {
                  const next = addDays(query.data.startsOn, 7);
                  setWeek(addDays(next, 7) > now ? "" : next);
                }}
              >
                <ChevronRight />
              </IconButton>
              {query.data.isCurrent ? null : (
                <Button variant="ghost" size="sm" onClick={() => setWeek("")}>
                  This week
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <SegmentedControl
                aria-label="Who to show"
                value={show === "behind" ? "behind" : ALL}
                onValueChange={(value) => value && setShow(value)}
              >
                <SegmentedControlItem value={ALL}>
                  Everyone <span className="font-normal text-muted-foreground">{matching.length}</span>
                </SegmentedControlItem>
                <SegmentedControlItem value="behind">
                  {query.data.isCurrent ? "Not there yet" : "Behind"}{" "}
                  <span className="font-normal text-muted-foreground">{behind.length}</span>
                </SegmentedControlItem>
              </SegmentedControl>
              <Button
                variant="outline"
                size="sm"
                disabled={query.isPlaceholderData || rows.length === 0}
                onClick={() => downloadCsv(`hours-${query.data.startsOn}.csv`, hoursCsv(query.data, rows))}
              >
                <Download aria-hidden />
                Export CSV
              </Button>
            </div>
          </div>

          {rows.length === 0 ? (
            <EmptyState
              title={
                needle
                  ? "Nobody matches your search"
                  : show === "behind"
                    ? "Everyone has done their hours"
                    : "Nobody was a member then"
              }
            />
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead className="hidden sm:table-cell">On duty</TableHead>
                    <TableHead className="w-px">
                      <span className="sr-only">Correct</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <HoursRow
                      key={row.member.id}
                      row={row}
                      onCorrect={() =>
                        setCorrecting({
                          member: row.member,
                          day: query.data.isCurrent ? now : query.data.startsOn
                        })
                      }
                    />
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
          {(everyone ?? []).every((row) => row.week.requirements.length === 0 && row.week.leaveDays === 0) ? (
            <p className="text-sm text-muted-foreground">
              No rank asks for hours yet. Set them on the page of a rank, and this page shows who falls short.
            </p>
          ) : null}
        </>
      )}

      <CorrectHoursDialog target={correcting} onClose={() => setCorrecting(null)} />
    </Stack>
  );
}

function HoursRow({ row, onCorrect }: { row: Row; onCorrect: () => void }) {
  const { member, departments, week, onLeaveUntil, canManage } = row;
  return (
    <TableRow>
      <TableCell className="align-top sm:align-middle">
        <div className="flex items-center gap-3">
          <PersonAvatar name={member.name} src={member.imageUrl} />
          <div className="min-w-0 leading-[18px]">
            <MemberLink slug={member.slug} className="break-words font-semibold">
              {member.name}
            </MemberLink>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
              {departments.map((posting) => (
                <span key={posting.id} className="inline-flex items-center gap-2">
                  {posting.rank?.name ?? "No rank"}
                  <DepartmentPlate department={posting} />
                </span>
              ))}
              {onLeaveUntil ? <span>On leave until {formatDay(onLeaveUntil)}</span> : null}
            </span>
          </div>
        </div>
        <WeekHours week={week} className="mt-2 pl-11 sm:hidden" />
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        <WeekHours week={week} />
      </TableCell>
      <TableCell className="text-right align-top sm:align-middle">
        {canManage ? (
          <Button size="sm" variant="ghost" aria-label={`Correct ${member.name}'s hours`} onClick={onCorrect}>
            Correct
          </Button>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

/** The most behind first, then those who did what was asked, then the rest by time on duty. */
function byShortfall(a: Row, b: Row) {
  const short = ({ week }: Row) =>
    Math.max(0, ...week.requirements.map(({ minutes, neededMinutes }) => neededMinutes - minutes));
  return (
    short(b) - short(a) ||
    Number(b.week.requirements.length > 0) - Number(a.week.requirements.length > 0) ||
    b.week.minutes - a.week.minutes ||
    a.member.name.localeCompare(b.member.name)
  );
}
