import { useState } from "react";
import { Plus } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Switch,
  useToast
} from "@openten8/ui";
import { canRankGrant, permissionDefinitions, type PermissionGroup } from "@openten8/permissions";

import { useCreateRank, useUpdateRank } from "../../lib/ranks";
import { useDepartments } from "../../lib/departments";
import { errorMessage } from "@openten8/api-client";
import { api, type Rank } from "../../lib/api";
import { CommunityImagePicker } from "@openten8/ui";

const PERMISSION_GROUP_ORDER: PermissionGroup[] = [
  "Department",
  "Members",
  "Applications",
  "Dispatch",
  "Records",
  "Radio",
  "Community"
];

/**
 * Permissions a rank of the given scope may grant, grouped for the editor in
 * catalog order. Department ranks see department-tier permissions; community
 * ranks also see community-tier ones.
 */
function permissionGroupsForScope(scope: "department" | "community") {
  const groups: { group: PermissionGroup; permissions: typeof permissionDefinitions }[] = [];
  for (const group of PERMISSION_GROUP_ORDER) {
    const permissions = permissionDefinitions.filter(
      (definition) => definition.group === group && canRankGrant(definition.key, scope)
    );
    if (permissions.length > 0) {
      groups.push({ group, permissions });
    }
  }
  return groups;
}

const COMMUNITY_WIDE = "__community__";
const RANK_FORM_STEPS = ["Details", "Permissions"] as const;

interface RankFormDialogProps {
  /** When provided, the dialog edits this rank instead of creating one. */
  rank?: Rank;
  /** Pre-selected department for new ranks (e.g. when adding within a group). */
  defaultDepartmentId?: string | null;
  /**
   * Lock the rank to a single department and hide the scope selector.
   * Used when managing ranks from within a department's detail screen.
   */
  lockedDepartmentId?: string;
  /** Lock the rank to community-wide scope (used on the Community ranks screen). */
  lockedCommunity?: boolean;
  /** Custom trigger element. Defaults to a "New rank" button for create. */
  trigger?: React.ReactNode;
  /**
   * Controlled open state. When `onOpenChange` is provided the dialog is driven by
   * the parent and renders no trigger — used to open it from an actions menu.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/** Create or edit a rank through the real rank API. */
export function RankFormDialog({
  rank,
  defaultDepartmentId,
  lockedDepartmentId,
  lockedCommunity,
  trigger,
  open,
  onOpenChange
}: RankFormDialogProps) {
  const controlled = onOpenChange !== undefined;
  const isEdit = Boolean(rank);
  const isSystemRank = Boolean(rank?.systemKey);
  const { toast } = useToast();
  const departments = useDepartments();
  const create = useCreateRank();
  const update = useUpdateRank(rank?.id ?? "");
  const mutation = isEdit ? update : create;

  const initialDepartment =
    lockedDepartmentId ?? (lockedCommunity ? null : rank ? rank.departmentId : defaultDepartmentId ?? null);

  const [internalOpen, setInternalOpen] = useState(false);
  const dialogOpen = controlled ? open ?? false : internalOpen;
  const [step, setStep] = useState(0);
  const [name, setName] = useState(rank?.name ?? "");
  const [departmentId, setDepartmentId] = useState<string>(initialDepartment ?? COMMUNITY_WIDE);
  const [iconUrl, setIconUrl] = useState<string | null>(rank?.iconUrl ?? null);
  const [permissions, setPermissions] = useState<string[]>(rank?.permissions ?? []);
  const [isAdmin, setIsAdmin] = useState<boolean>(rank?.isAdmin ?? false);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [permissionSearch, setPermissionSearch] = useState("");

  const isLastStep = step === RANK_FORM_STEPS.length - 1;
  const scope: "department" | "community" = departmentId === COMMUNITY_WIDE ? "community" : "department";
  const allPermissionGroups = permissionGroupsForScope(scope);

  /*
    Fifty-odd switches in one scroll box, and the only way to find "can they
    delete a document" was to read all of them. Match on the label, the
    description, and the key itself — staff who know the catalog search by key.
  */
  const permissionGroups = (() => {
    const needle = permissionSearch.trim().toLowerCase();
    if (!needle) return allPermissionGroups;
    return allPermissionGroups
      .map((entry) => ({
        ...entry,
        permissions: entry.permissions.filter((permission) =>
          [permission.label, permission.description, permission.key].some((value) =>
            value.toLowerCase().includes(needle)
          )
        )
      }))
      .filter((entry) => entry.permissions.length > 0);
  })();

  function togglePermission(key: string, granted: boolean) {
    setPermissions((prev) => (granted ? [...new Set([...prev, key])] : prev.filter((k) => k !== key)));
  }

  /** Grant or revoke every permission currently listed under one group. */
  function toggleGroup(keys: string[], granted: boolean) {
    setPermissions((prev) =>
      granted ? [...new Set([...prev, ...keys])] : prev.filter((key) => !keys.includes(key))
    );
  }

  // Switching scope drops permissions the new scope can't grant (e.g. community
  // permissions when a rank becomes a department rank).
  function changeDepartment(value: string) {
    setDepartmentId(value);
    const nextScope = value === COMMUNITY_WIDE ? "community" : "department";
    setPermissions((prev) => prev.filter((key) => canRankGrant(key, nextScope)));
  }

  function reset() {
    setStep(0);
    setName(rank?.name ?? "");
    setDepartmentId(initialDepartment ?? COMMUNITY_WIDE);
    setIconUrl(rank?.iconUrl ?? null);
    setPermissions(rank?.permissions ?? []);
    setIsAdmin(rank?.isAdmin ?? false);
    setNameError(undefined);
    setPermissionSearch("");
    mutation.reset();
  }

  function handleOpenChange(next: boolean) {
    if (controlled) {
      onOpenChange?.(next);
    } else {
      setInternalOpen(next);
    }
    if (!next) reset();
  }

  function validateStep() {
    if (step === 0 && name.trim().length < 2) {
      setNameError("Enter a rank name (at least 2 characters).");
      return false;
    }
    setNameError(undefined);
    return true;
  }

  function submit() {
    mutation.mutate(
      {
        name: name.trim(),
        departmentId: departmentId === COMMUNITY_WIDE ? null : departmentId,
        iconUrl,
        permissions,
        isAdmin
      },
      {
        onSuccess: (saved) => {
          toast({ title: isEdit ? "Rank updated" : `Created ${saved.name}`, variant: "success" });
          handleOpenChange(false);
        }
      }
    );
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!validateStep()) return;
    if (isLastStep) {
      submit();
    } else {
      setStep((current) => current + 1);
    }
  }

  return (
    <Dialog open={dialogOpen} onOpenChange={handleOpenChange}>
      {controlled ? null : (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button>
              <Plus aria-hidden />
              New rank
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent className="flex flex-col gap-0 overflow-y-hidden p-0 sm:max-w-lg">
        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="border-b border-border p-6 pb-4">
            <DialogTitle>{isEdit ? "Edit rank" : "Create a rank"}</DialogTitle>
            <DialogDescription>
              Step {step + 1} of {RANK_FORM_STEPS.length} · {RANK_FORM_STEPS[step]}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
            {mutation.isError ? (
              <Alert variant="destructive">
                <AlertTitle>{isEdit ? "Couldn't save rank" : "Couldn't create rank"}</AlertTitle>
                <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
              </Alert>
            ) : null}

            {step === 0 ? (
              <Stack gap="md">
                <Field required error={nameError}>
                  <FieldLabel>Name</FieldLabel>
                  <FieldControl>
                    <Input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="Sergeant"
                      autoFocus={!isSystemRank}
                      maxLength={120}
                      required
                      disabled={isSystemRank}
                    />
                  </FieldControl>
                  {isSystemRank ? (
                    <FieldDescription>This is a built-in rank — its name and scope are fixed.</FieldDescription>
                  ) : null}
                </Field>

                <Field>
                  <FieldLabel>Icon</FieldLabel>
                  <CommunityImagePicker
                    api={api}
                    scope="rank_icon"
                    value={iconUrl}
                    onChange={setIconUrl}
                  />
                  <FieldDescription>Rank insignia shown across the CMS.</FieldDescription>
                </Field>

                {lockedDepartmentId || lockedCommunity || isSystemRank ? null : (
                  <Field>
                    <FieldLabel>Scope</FieldLabel>
                    <Select value={departmentId} onValueChange={changeDepartment}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={COMMUNITY_WIDE}>Community-wide</SelectItem>
                        {(departments.data ?? []).map((department) => (
                          <SelectItem key={department.id} value={department.id}>
                            {department.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FieldDescription>Department ranks only apply to members of that department.</FieldDescription>
                  </Field>
                )}
              </Stack>
            ) : null}

            {step === 1 ? (
              <div>
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-md border border-border px-4 py-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-foreground">Administrator</span>
                    <span className="block text-xs text-muted-foreground">
                      {scope === "community"
                        ? "Grants every community and department permission."
                        : "Grants every permission for this department."}
                    </span>
                  </span>
                  <Switch checked={isAdmin} onCheckedChange={setIsAdmin} />
                </label>

                <div className="mt-3">
                  <Input
                    value={permissionSearch}
                    onChange={(event) => setPermissionSearch(event.target.value)}
                    placeholder="Search permissions"
                    aria-label="Search permissions"
                    disabled={isAdmin}
                  />
                </div>

                <div
                  className={`mt-3 overflow-hidden rounded-md border border-border ${
                    isAdmin ? "opacity-60" : ""
                  }`}
                >
                  {permissionGroups.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                      No permissions match “{permissionSearch.trim()}”.
                    </p>
                  ) : null}
                  {permissionGroups.map(({ group, permissions: groupPermissions }) => {
                    const groupKeys = groupPermissions.map((permission) => permission.key);
                    const allGranted = groupKeys.every((key) => permissions.includes(key));
                    return (
                    <div key={group}>
                      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-muted/80 px-4 py-1.5 backdrop-blur">
                        <p className="text-label">{group}</p>
                        {/* Granting a whole area was fifteen individual clicks. */}
                        <button
                          type="button"
                          disabled={isAdmin}
                          onClick={() => toggleGroup(groupKeys, !allGranted)}
                          className="rounded-sm text-xs font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                        >
                          {allGranted ? "Clear all" : "Select all"}
                        </button>
                      </div>
                      <div className="divide-y divide-border">
                        {groupPermissions.map((permission) => (
                          <label
                            key={permission.key}
                            className="flex cursor-pointer items-center justify-between gap-4 px-4 py-2.5 hover:bg-muted/40"
                          >
                            <span className="min-w-0">
                              <span className="block text-sm font-medium text-foreground">{permission.label}</span>
                              <span className="block text-xs text-muted-foreground">{permission.description}</span>
                            </span>
                            <Switch
                              checked={isAdmin || permissions.includes(permission.key)}
                              disabled={isAdmin}
                              onCheckedChange={(checked) => togglePermission(permission.key, checked)}
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <DialogFooter className="border-t border-border p-6 pt-4">
            <Button
              type="button"
              variant="ghost"
              className="sm:mr-auto"
              onClick={() => handleOpenChange(false)}
              disabled={mutation.isPending}
            >
              Cancel
            </Button>
            {step > 0 ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep((current) => current - 1)}
                disabled={mutation.isPending}
              >
                Back
              </Button>
            ) : null}
            <Button type="submit" loading={mutation.isPending}>
              {isLastStep ? (isEdit ? "Save changes" : "Create rank") : "Next"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
