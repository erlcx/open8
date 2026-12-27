import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, MoreHorizontal } from "lucide-react";
import {
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  DepartmentCrest,
  DepartmentPlate,
  ErrorState,
  Forbidden,
  IconButton,
  Input,
  LoadingState,
  PageHeader,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast
} from "@open8/ui";

import { useArchiveDepartment, useDepartments } from "../../lib/departments";
import { errorMessage, isForbidden } from "@open8/api-client";
import type { DepartmentListItem } from "../../lib/api";
import { useConfirm } from "../../lib/use-confirm";
import { useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";
import { archiveConsequence } from "./archive-copy";
import { DepartmentFormDialog } from "./department-form-dialog";

export function DepartmentsPage() {
  const { viewer } = useCommunityContext();
  const query = useDepartments({ enabled: viewer.canReadDepartments });
  const [search, setSearch] = useSearchParamState("q", "", { replace: true });

  const departments = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return query.data ?? [];
    return (query.data ?? []).filter((department) =>
      [department.name, department.shortName ?? "", department.description ?? ""].some((value) =>
        value.toLowerCase().includes(needle)
      )
    );
  }, [query.data, search]);

  // Someone may run the staff ranks without seeing the departments.
  const onlyRanks = viewer.canManageRanks && !viewer.canReadDepartments;
  if (!onlyRanks && (!viewer.canReadDepartments || (query.isError && isForbidden(query.error)))) {
    return (
      <Forbidden
        requiredPermission="cms.departments.read"
        description="You don't have permission to see the departments."
      />
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        title="Departments"
        count={query.data?.length}
        actions={
          <>
            {query.data && query.data.length > 0 ? (
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Sheriff's Office"
                className="w-full sm:w-60"
                aria-label="Search departments"
              />
            ) : null}
            {viewer.canManageDepartments ? <DepartmentFormDialog /> : null}
          </>
        }
      />

      {viewer.canManageRanks ? (
        <Card interactive>
          <Link
            to="/ranks"
            className="flex items-center gap-4 rounded-lg px-5 py-3.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Staff ranks</span>
              <span className="block text-muted-foreground">
                These work across the whole community. A department's own ranks only work inside it.
              </span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </Card>
      ) : null}

      {onlyRanks ? null : query.isPending ? (
        <LoadingState label="Loading departments…" />
      ) : query.isError ? (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState title="No departments yet" />
      ) : departments.length === 0 ? (
        <EmptyState title={`No departments match “${search.trim()}”`} />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Members</TableHead>
                <TableHead className="hidden sm:table-cell">Ranks</TableHead>
                <TableHead className="hidden sm:table-cell">Callsigns</TableHead>
                {viewer.canManageDepartments ? (
                  <TableHead className="w-px">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {departments.map((department) => (
                <DepartmentRow
                  key={department.id}
                  department={department}
                  canManage={viewer.canManageDepartments}
                />
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}

function DepartmentRow({
  department,
  canManage
}: {
  department: DepartmentListItem;
  canManage: boolean;
}) {
  return (
    <TableRow>
      <TableCell className="w-full">
        <Link
          to={`/departments/${department.slug}`}
          className="group flex items-center gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <DepartmentCrest department={department} />
          <span className="min-w-0 leading-[18px]">
            <span className="flex items-center gap-2 font-semibold">
              <span className="group-hover:underline">{department.name}</span>
              {/* Without a badge the crest already is the short name. */}
              {department.iconUrl ? <DepartmentPlate department={department} /> : null}
            </span>
            {department.description ? (
              <span className="line-clamp-1 text-[13px] text-muted-foreground">{department.description}</span>
            ) : null}
          </span>
        </Link>
      </TableCell>
      <TableCell className="tabular-nums">{department.memberCount}</TableCell>
      <TableCell className="hidden tabular-nums sm:table-cell">{department.rankCount}</TableCell>
      <TableCell className="text-callsign hidden whitespace-nowrap sm:table-cell">{department.callsignFormat}</TableCell>
      {canManage ? (
        <TableCell className="text-right">
          <DepartmentActionsMenu department={department} />
        </TableCell>
      ) : null}
    </TableRow>
  );
}

function DepartmentActionsMenu({
  department
}: {
  department: DepartmentListItem;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const archive = useArchiveDepartment(department.id);
  const [editOpen, setEditOpen] = useState(false);

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleArchive() {
    await archive.mutateAsync(undefined);
    toast({ title: `Archived ${department.name}`, variant: "success" });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton size="sm" variant="ghost" label={`Actions for ${department.name}`}>
            <MoreHorizontal />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditOpen(true)}>
            Edit
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            destructive
            onSelect={() =>
              confirm({
                title: `Archive ${department.name}?`,
                description: archiveConsequence,
                confirmLabel: "Archive department",
                destructive: true,
                onConfirm: handleArchive
              })
            }
          >
            Archive
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DepartmentFormDialog
        department={department}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
      {dialog}
    </>
  );
}
