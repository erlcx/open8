import { citationStatuses, warrantStatuses, type CadModule } from "@open8/types";

import type { CadAccess, CadCapabilities, LeoRecordType } from "../../lib/api";
import { canUseModule } from "../../lib/modules";

/** How citations, warrants and arrests differ. */
export interface RecordTypeConfig {
  type: LeoRecordType;
  module: CadModule;
  noun: string;
  plural: string;
  /** What making a new one is called, on the button and on the dialog it opens. */
  issueLabel: string;
  canManage: (capabilities: CadCapabilities) => boolean;
  /** Every status it can have. Arrests have none. */
  statuses: readonly string[];
  /** Where it can go from each status, and what doing so is called. */
  transitions: Record<string, { to: string; label: string; done: string }[]>;
}

export const recordTypes: Record<LeoRecordType, RecordTypeConfig> = {
  citation: {
    type: "citation",
    module: "citations",
    noun: "Citation",
    plural: "Citations",
    issueLabel: "Issue citation",
    canManage: (c) => c.canManageCitations,
    statuses: citationStatuses,
    transitions: {
      issued: [
        { to: "paid", label: "Mark paid", done: "paid" },
        { to: "voided", label: "Void citation", done: "voided" }
      ]
    }
  },
  arrest: {
    type: "arrest",
    module: "arrests",
    noun: "Arrest",
    plural: "Arrests",
    issueLabel: "Log arrest",
    canManage: (c) => c.canManageArrests,
    statuses: [],
    transitions: {}
  },
  warrant: {
    type: "warrant",
    module: "warrants",
    noun: "Warrant",
    plural: "Warrants",
    issueLabel: "Issue warrant",
    canManage: (c) => c.canManageWarrants,
    statuses: warrantStatuses,
    transitions: {
      active: [
        { to: "served", label: "Mark served", done: "served" },
        { to: "expired", label: "Mark expired", done: "expired" },
        { to: "voided", label: "Void warrant", done: "voided" }
      ]
    }
  }
};

/** What this member may write against a person: a citation, an arrest, a warrant. */
export function issuableTypes(access: CadAccess): RecordTypeConfig[] {
  return Object.values(recordTypes).filter(
    (config) => config.canManage(access.capabilities) && canUseModule(access, config.module)
  );
}
