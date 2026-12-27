import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearchParamState } from "@open8/app-shell";
import { Button } from "@open8/ui";

import { api, type LeoRecordType } from "../../lib/api";
import { formatDate } from "../../lib/dates";
import { paths } from "../../lib/paths";
import { useDebounced } from "../../lib/use-debounced";
import { useCad } from "../shell/cad-context";
import { FormDialog } from "./form-dialog";
import { CivilianPresence } from "./in-game-badge";
import { FilterSelect, inAddress, RecordList, RecordRow, RowDate, SearchInput } from "./record-list";
import { RecordForm } from "./record-form-dialog";
import { recordTypes } from "./record-types";
import { recordAmount, RecordStatus, recordStatusLabel, RecordSummary } from "./shared";

/** Warrants, citations or arrests, newest first: who, what for, and the fine. */
export function LeoRecordsPage({ type }: { type: LeoRecordType }) {
  const config = recordTypes[type];
  const { capabilities } = useCad();
  const navigate = useNavigate();
  const canManage = config.canManage(capabilities);
  // People come to the warrants for the ones they can still act on.
  const usual = type === "warrant" ? "active" : "all";
  const [search, setSearch] = useSearchParamState("q", "", inAddress);
  const [statusParam, setStatus] = useSearchParamState("status", usual, inAddress);
  const [adding, setAdding] = useState(false);
  const wanted = useDebounced(search.trim());
  const status = statusParam === "all" || config.statuses.includes(statusParam) ? statusParam : usual;
  const plural = config.plural.toLowerCase();

  const query = useQuery({
    queryKey: ["cad", "records", type, { search: wanted, status }],
    queryFn: () =>
      api.listRecords(type, { search: wanted || undefined, status: status === "all" ? undefined : status }),
    placeholderData: keepPreviousData
  });

  return (
    <>
      <RecordList
        title={config.plural}
        query={query}
        items={query.data?.records}
        limit={200}
        empty={
          wanted
            ? `No ${plural} match.`
            : status === "all"
              ? `No ${plural} yet.`
              : `No ${recordStatusLabel(status).toLowerCase()} ${plural}.`
        }
        actions={
          <>
            <SearchInput
              value={search}
              onChange={setSearch}
              label={`Search ${plural} by name or offense`}
              placeholder="Tariq Okafor or speeding"
            />
            {config.statuses.length > 0 ? (
              <FilterSelect
                label="Status"
                value={status}
                onChange={setStatus}
                options={[
                  { value: "all", label: `All ${plural}` },
                  ...config.statuses.map((value) => ({ value, label: recordStatusLabel(value) }))
                ]}
              />
            ) : null}
            {canManage ? (
              <Button onClick={() => setAdding(true)} disabled={!query.data}>
                {config.issueLabel}
              </Button>
            ) : null}
          </>
        }
      >
        {(record) => {
          const amount = recordAmount(query.data!.fields, record.values);
          return (
            <RecordRow
              to={paths.record(type, record.id)}
              title={record.character.displayName}
              detail={<RecordSummary fields={query.data!.fields} values={record.values} />}
            >
              <CivilianPresence robloxUserId={record.owner.robloxUserId} />
              {/* When only one status is listed, every row has it. */}
              {status === "all" ? <RecordStatus type={type} status={record.status} /> : null}
              {amount ? <span className="shrink-0 text-right text-sm tabular-nums sm:w-20">{amount}</span> : null}
              <RowDate>{formatDate(record.occurredAt)}</RowDate>
            </RecordRow>
          );
        }}
      </RecordList>

      <FormDialog open={adding} onClose={() => setAdding(false)} title={config.issueLabel}>
        <RecordForm
          recordType={type}
          fields={query.data?.fields ?? []}
          onSaved={(record) => navigate(paths.record(type, record.id))}
          onCancel={() => setAdding(false)}
        />
      </FormDialog>
    </>
  );
}
