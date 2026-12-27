import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EntityIcon,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  useToast
} from "@openten8/ui";

import { api, type CadAccess } from "../../lib/api";
import { errorMessage } from "@openten8/api-client";
import { invalidateDispatch } from "../../lib/query";

/**
 * The go-on-duty dialog: pick the department you're repping (defaulting the
 * callsign from the assignment) and start a duty session. Shared by the Units
 * panel and the Top Bar duty widget.
 */
export function GoOnDutyDialog({
  access,
  open,
  onOpenChange,
  onDone
}: {
  access: CadAccess;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [departmentId, setDepartmentId] = useState<string>("");
  const [callsign, setCallsign] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      api.goOnDuty({
        departmentId: departmentId || null,
        callsign: callsign.trim() || null
      }),
    onSuccess: () => {
      // The websocket normally pushes the new board, but every consumer reads
      // the units key with `staleTime: Infinity` — if the socket is down, the
      // duty widget would keep offering "Go on duty" with no way back.
      invalidateDispatch(queryClient);
      onDone();
      toast({ title: "On duty", variant: "success" });
      onOpenChange(false);
      setDepartmentId("");
      setCallsign("");
    },
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });

  const selectedDept = access.departments.find((dept) => dept.id === departmentId) ?? null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate();
          }}
        >
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>Go on duty</DialogTitle>
              <DialogDescription>
                Start working as a unit. Pick the department you're repping and your callsign.
              </DialogDescription>
            </DialogHeader>

            <Field>
              <FieldLabel>Department</FieldLabel>
              {access.departments.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  You're not assigned to a department — you can still go on duty without one.
                </p>
              ) : (
                <Select
                  value={departmentId}
                  onValueChange={(value) => {
                    setDepartmentId(value);
                    const dept = access.departments.find((d) => d.id === value);
                    if (dept?.callsign && !callsign) setCallsign(dept.callsign);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="No department" />
                  </SelectTrigger>
                  <SelectContent>
                    {access.departments.map((dept) => (
                      <SelectItem key={dept.id} value={dept.id}>
                        <span className="flex items-center gap-2">
                          <EntityIcon src={dept.iconUrl} alt="" className="size-5" />
                          {dept.name}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>

            <Field>
              <FieldLabel>Callsign</FieldLabel>
              <FieldControl>
                <Input
                  value={callsign}
                  onChange={(event) => setCallsign(event.target.value)}
                  placeholder={selectedDept?.callsign ?? "1A-12"}
                  maxLength={60}
                />
              </FieldControl>
            </Field>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
                Cancel
              </Button>
              <Button type="submit" loading={mutation.isPending}>
                Go on duty
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
