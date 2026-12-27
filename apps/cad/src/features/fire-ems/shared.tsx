import { Badge } from "@openten8/ui";
import type { CadIncidentStatus } from "@openten8/types";

import { useIncidentTypes } from "../../lib/cad-options";

/** Shared Fire/EMS presentation helpers — incident type and status badges. */

export function IncidentTypeBadge({ type }: { type: string }) {
  const { label, color } = useIncidentTypes().get(type);
  return <Badge variant={color}>{label}</Badge>;
}

export function IncidentStatusBadge({ status }: { status: CadIncidentStatus }) {
  return (
    <Badge variant={status === "filed" ? "success" : "warning"}>
      {status === "filed" ? "Filed" : "Draft"}
    </Badge>
  );
}
