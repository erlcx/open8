import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api, type AuditLogQuery } from "./api";

/** Query keys for the audit log, nested under the community scope. */
export const auditKeys = {
  all: () => ["community", "audit"] as const,
  list: (filters: AuditLogQuery) => [...auditKeys.all(), "list", filters] as const,
  filters: () => [...auditKeys.all(), "filters"] as const
};

export function useAuditLogs(filters: AuditLogQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: auditKeys.list(filters),
    queryFn: () => api.listAuditLogs(filters),
    enabled: options.enabled ?? true,
    // Keep the previous page visible while the next page / new filter loads.
    placeholderData: keepPreviousData
  });
}

/** The actors and object types present in this community's audit log. */
export function useAuditLogFilterOptions(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: auditKeys.filters(),
    queryFn: () => api.getAuditLogFilters(),
    enabled: options.enabled ?? true
  });
}
