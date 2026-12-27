import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  api,
  type CivilianRecordType,
  type CreateRecordInput,
  type UpdateRecordInput
} from "./api";
import { invalidateCommunity } from "./query-keys";

export const recordKeys = {
  all: () => ["community", "records"] as const,
  list: (recordType: CivilianRecordType, characterId: string) =>
    [...recordKeys.all(), recordType, "list", characterId] as const
};

/** Records of one type against one character (the profile's Records tab). */
export function useRecords(recordType: CivilianRecordType, characterId: string) {
  return useQuery({
    queryKey: recordKeys.list(recordType, characterId),
    queryFn: () => api.listRecords(recordType, { characterId }),
    enabled: Boolean(characterId)
  });
}

export function useCreateRecord(recordType: CivilianRecordType) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRecordInput) => api.createRecord(recordType, input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}

export function useUpdateRecord(recordType: CivilianRecordType, recordId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateRecordInput) => api.updateRecord(recordType, recordId, input),
    onSuccess: () => {
      invalidateCommunity(queryClient);
    }
  });
}
