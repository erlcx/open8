import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@open8/ui";
import { errorMessage } from "@open8/api-client";

import { canGoOnDuty } from "../../lib/access";
import { withoutAlert } from "../../lib/alerts";
import { api, type CadAccess, type GoOnDutyInput } from "../../lib/api";
import { invalidateDispatch, unitsQuery } from "../../lib/query";
import { useCad } from "../shell/cad-context";

/** Your own unit, or null while you're off duty. */
export function useMyUnit() {
  const access = useCad();
  const units = useQuery({ ...unitsQuery(), enabled: canGoOnDuty(access) });
  return {
    units,
    unit: units.data?.find((unit) => unit.membershipId === access.membershipId) ?? null
  };
}

/** The department someone goes on duty for unless they pick another: their last, or their first. */
export function usualDepartment({ departments, lastDepartmentId }: CadAccess) {
  return departments.find(({ id }) => id === lastDepartmentId) ?? departments[0] ?? null;
}

/** What you do with your own unit. The screen shows the result, so only errors speak up. */
export function useDutyActions() {
  const access = useCad();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const options = {
    onSettled: () => {
      invalidateDispatch(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["cad", "call"] });
    },
    onError: (error: unknown) => toast({ title: errorMessage(error), variant: "destructive" })
  };

  return {
    goOnDuty: useMutation({
      mutationFn: (input?: GoOnDutyInput) => {
        const department = usualDepartment(access);
        return api.goOnDuty(
          input ?? { departmentId: department?.id ?? null, callsign: department?.callsign ?? null }
        );
      },
      ...options
    }),
    goOffDuty: useMutation({ mutationFn: (unitId: string) => api.goOffDuty(unitId), ...options }),
    setStatus: useMutation({
      mutationFn: ({ unitId, status }: { unitId: string; status: string }) =>
        api.setUnitStatus(unitId, { status }),
      ...options
    }),
    takeCall: useMutation({
      mutationFn: ({ callId, unitId }: { callId: string; unitId: string }) =>
        withoutAlert(() => api.assignUnit(callId, unitId)),
      ...options
    }),
    leaveCall: useMutation({
      mutationFn: ({ callId, unitId }: { callId: string; unitId: string }) =>
        api.clearUnitFromCall(callId, unitId),
      ...options
    }),
    closeCall: useMutation({ mutationFn: (callId: string) => api.closeCall(callId), ...options })
  };
}
