import { StatusIndicator } from "@open8/ui";
import type { MemberStatus } from "@open8/types";

import { formatDay } from "../../lib/format";
import { statusLabel, statusTone } from "./member-status";

/** Suspended, removed, banned or on leave. Being an active member goes without saying. */
export function MemberStatusIndicator({
  status,
  onLeaveUntil = null
}: {
  status: MemberStatus;
  onLeaveUntil?: string | null;
}) {
  if (status === "active") {
    return onLeaveUntil ? <StatusIndicator label={`On leave until ${formatDay(onLeaveUntil)}`} /> : null;
  }
  return <StatusIndicator tone={statusTone[status]} label={statusLabel[status]} />;
}
