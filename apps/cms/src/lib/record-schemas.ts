import { useQuery } from "@tanstack/react-query";
import type { FirstClassRecordType } from "@openten8/types";

import { api } from "./api";

export const recordSchemaKeys = {
  all: () => ["community", "record-schemas"] as const,
  type: (recordType: string) => ["community", "record-schemas", recordType] as const
};

export function useRecordFields(recordType: FirstClassRecordType) {
  return useQuery({
    queryKey: recordSchemaKeys.type(recordType),
    queryFn: () => api.listRecordFields(recordType)
  });
}
