import { StatusIndicator } from "@open8/ui";
import type { MemberStatus } from "@open8/types";

import { statusLabel, statusTone } from "./member-status";

/** Suspended, removed or banned. Being an active member goes without saying. */
export function MemberStatusIndicator({ status }: { status: MemberStatus }) {
  if (status === "active") return null;
  return <StatusIndicator tone={statusTone[status]} label={statusLabel[status]} />;
}
