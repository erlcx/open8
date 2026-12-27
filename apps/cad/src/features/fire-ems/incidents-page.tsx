import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearchParamState } from "@open8/app-shell";
import { Button, DepartmentPlate } from "@open8/ui";

import { api } from "../../lib/api";
import { useIncidentTypes } from "../../lib/cad-options";
import { formatDate } from "../../lib/dates";
import { paths } from "../../lib/paths";
import { FormDialog } from "../records/form-dialog";
import {
  FilterSelect,
  inAddress,
  RecordList,
  RecordRow,
  RowDate,
  SearchInput
} from "../records/record-list";
import { useCad } from "../shell/cad-context";
import { placeLabel } from "../dispatch/shared";
import { IncidentForm } from "./incident-form-dialog";
import { Draft } from "./shared";

/** Fire and EMS reports, newest first. */
export function IncidentsPage() {
  const access = useCad();
  const navigate = useNavigate();
  const types = useIncidentTypes();
  const [search, setSearch] = useSearchParamState("q", "", inAddress);
  const [statusParam, setStatus] = useSearchParamState("status", "all", inAddress);
  const [type, setType] = useSearchParamState("type", "all", inAddress);
  const [writing, setWriting] = useState(false);
  const status = statusParam === "draft" || statusParam === "filed" ? statusParam : "all";

  const query = useQuery({
    queryKey: ["cad", "incidents", { status, type }],
    queryFn: () =>
      api.listIncidents({
        status: status === "all" ? undefined : status,
        type: type === "all" ? undefined : type
      }),
    placeholderData: keepPreviousData
  });
  const needle = search.trim().toLowerCase();
  const incidents = useMemo(
    () =>
      query.data?.incidents.filter((incident) =>
        [`#${incident.incidentNumber}`, incident.title, incident.location, incident.postal].some((text) =>
          text?.toLowerCase().includes(needle)
        )
      ),
    [query.data, needle]
  );

  return (
    <>
      <RecordList
        title="Fire and EMS reports"
        query={query}
        items={incidents}
        limit={200}
        empty={needle || status !== "all" || type !== "all" ? "No reports match." : "No reports yet."}
        actions={
          <>
            <SearchInput
              value={search}
              onChange={setSearch}
              label="Search reports by number, title or place"
              placeholder="Grand Avenue or #12"
            />
            <FilterSelect
              label="Status"
              value={status}
              onChange={setStatus}
              options={[
                { value: "all", label: "All reports" },
                { value: "draft", label: "Drafts" },
                { value: "filed", label: "Filed" }
              ]}
            />
            <FilterSelect
              label="Type"
              value={type}
              onChange={setType}
              options={[
                { value: "all", label: "All types" },
                ...types
                  .offeredWith(type)
                  .map(({ key, label }) => ({ value: key, label }))
              ]}
            />
            {access.capabilities.canManageFireEms ? (
              <Button onClick={() => setWriting(true)}>New report</Button>
            ) : null}
          </>
        }
      >
        {(incident) => (
          <RecordRow
            to={paths.incident(incident.id)}
            lead={
              <span className="w-9 shrink-0 text-sm tabular-nums text-muted-foreground">
                #{incident.incidentNumber}
              </span>
            }
            title={incident.title}
            detail={[types.get(incident.type).label, placeLabel(incident)].filter(Boolean).join(". ")}
          >
            {incident.status === "draft" ? <Draft /> : null}
            {incident.department ? (
              <span className="max-sm:hidden">
                <DepartmentPlate department={incident.department} />
              </span>
            ) : null}
            <RowDate>{formatDate(incident.occurredAt)}</RowDate>
          </RecordRow>
        )}
      </RecordList>

      <FormDialog open={writing} onClose={() => setWriting(false)} title="New report">
        <IncidentForm
          access={access}
          onSaved={(incident) => navigate(paths.incident(incident.id))}
          onCancel={() => setWriting(false)}
        />
      </FormDialog>
    </>
  );
}
