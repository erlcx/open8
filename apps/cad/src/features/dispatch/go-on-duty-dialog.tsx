import { useState } from "react";
import {
  Button,
  DepartmentPlate,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@open8/ui";

import type { CadAccess } from "../../lib/api";
import { useDutyActions, usualDepartment } from "../duty/use-duty";

const NONE = "none";

/** Go on duty for another department than usual, or under another callsign. */
export function GoOnDutyDialog({
  access,
  open,
  onOpenChange
}: {
  access: CadAccess;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="max-w-[min(26rem,calc(100vw-1rem))]">
        <DialogHeader>
          <DialogTitle>Go on duty</DialogTitle>
        </DialogHeader>
        <DutyForm access={access} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function DutyForm({ access, onClose }: { access: CadAccess; onClose: () => void }) {
  const usual = usualDepartment(access);
  const { goOnDuty } = useDutyActions();
  const [departmentId, setDepartmentId] = useState(usual?.id ?? NONE);
  const [callsign, setCallsign] = useState(usual?.callsign ?? "");

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        goOnDuty.mutate(
          {
            departmentId: departmentId === NONE ? null : departmentId,
            callsign: callsign.trim() || null
          },
          { onSuccess: onClose }
        );
      }}
    >
      {access.departments.length > 0 ? (
        <Field>
          <FieldLabel>Department</FieldLabel>
          <Select
            value={departmentId}
            onValueChange={(id) => {
              setDepartmentId(id);
              // Each department gives its members their own callsign.
              setCallsign(access.departments.find((entry) => entry.id === id)?.callsign ?? "");
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {access.departments.map((department) => (
                <SelectItem key={department.id} value={department.id}>
                  <span className="flex items-center gap-2">
                    <DepartmentPlate department={department} />
                    {department.name}
                  </span>
                </SelectItem>
              ))}
              <SelectItem value={NONE}>No department</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      ) : null}

      <Field>
        <FieldLabel>Callsign</FieldLabel>
        <FieldControl>
          <Input
            value={callsign}
            onChange={(event) => setCallsign(event.target.value)}
            placeholder="1A-12"
            maxLength={60}
          />
        </FieldControl>
      </Field>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose} disabled={goOnDuty.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={goOnDuty.isPending}>
          Go on duty
        </Button>
      </DialogFooter>
    </form>
  );
}
