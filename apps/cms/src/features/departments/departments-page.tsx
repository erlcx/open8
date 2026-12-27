import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, Building2, MoreHorizontal, Pencil, Search, Users } from "lucide-react";
import {
  Badge,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  EntityIcon,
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
} from "@openten8/ui";

import { useArchiveDepartment, useDepartments } from "../../lib/departments";
import { errorMessage, isForbidden } from "@openten8/api-client";
import type { DepartmentListItem } from "../../lib/api";
import { useConfirm } from "../../lib/use-confirm";
import { useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";
import { DepartmentFormDialog } from "./department-form-dialog";

export function DepartmentsPage() {
  const { community, viewer } = useCommunityContext();
  const query = useDepartments();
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

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Departments"
        description="Create and manage departments, leadership, and rank organization."
        actions={viewer.canManageDepartments ? <DepartmentFormDialog /> : null}
      />

      {query.data && query.data.length > 0 ? (
        <div className="relative w-full sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search departments"
            className="pl-9"
            aria-label="Search departments"
          />
        </div>
      ) : null}

      {query.isPending ? (
        <LoadingState label="Loading departments…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden
            requiredPermission="cms.departments.read"
            description="You don't have permission to view this community's departments."
          />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : query.data.length === 0 ? (
        <EmptyState
          icon={<Building2 aria-hidden />}
          title="No departments yet"
          description={
            viewer.canManageDepartments
              ? "Create your first department to organize members and rank ladders."
              : "Departments your community creates will appear here."
          }
        />
      ) : departments.length === 0 ? (
        <EmptyState
          icon={<Building2 aria-hidden />}
          title="No departments match your search"
          description={`Nothing here matches “${search.trim()}”.`}
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Department</TableHead>
                <TableHead>Personnel</TableHead>
                <TableHead>Ranks</TableHead>
                <TableHead>Callsign</TableHead>
                {viewer.canManageDepartments ? (
                  <TableHead className="w-px text-right">Actions</TableHead>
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
      <TableCell>
        <Link
          to={`/departments/${department.slug}`}
          className="flex items-center gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <EntityIcon src={department.iconUrl} alt={department.name} />
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="font-medium text-foreground hover:underline">{department.name}</span>
              {department.shortName ? <Badge variant="neutral">{department.shortName}</Badge> : null}
            </span>
            {department.description ? (
              <span className="block truncate text-xs text-muted-foreground">{department.description}</span>
            ) : null}
          </span>
        </Link>
      </TableCell>
      <TableCell className="font-mono text-sm tabular-nums text-muted-foreground">
        {department.memberCount}
      </TableCell>
      <TableCell className="font-mono text-sm tabular-nums text-muted-foreground">
        {department.rankCount}
      </TableCell>
      <TableCell className="font-mono text-sm text-muted-foreground">
        {department.callsignFormat ?? "—"}
      </TableCell>
      {canManage ? (
        <TableCell className="text-right">
          <DepartmentActionsMenu department={department} />
        </TableCell>
      ) : null}
    </TableRow>
  );
}

/**
 * Row actions, so renaming a department isn't a four-screen trip through the
 * detail page's Settings tab.
 */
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
    toast({ title: `${department.name} archived`, variant: "success" });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton size="sm" variant="ghost" label={`${department.name} actions`}>
            <MoreHorizontal />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditOpen(true)}>
            <Pencil aria-hidden />
            Edit
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to={`/departments/${department.slug}?tab=members`}>
              <Users aria-hidden />
              Personnel
            </Link>
          </DropdownMenuItem>
          {department.archivedAt ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                destructive
                onSelect={() =>
                  confirm({
                    title: `Archive ${department.name}?`,
                    description:
                      "Archiving hides the department from the active list. Its members and ranks are kept.",
                    confirmLabel: "Archive department",
                    destructive: true,
                    onConfirm: handleArchive
                  })
                }
              >
                <Archive aria-hidden />
                Archive
              </DropdownMenuItem>
            </>
          )}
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
