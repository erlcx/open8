import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearchParamState } from "@open8/app-shell";
import { Button } from "@open8/ui";

import { api } from "../../lib/api";
import { formatDate } from "../../lib/dates";
import { paths } from "../../lib/paths";
import { useCad } from "../shell/cad-context";
import { BoloForm } from "./bolo-form-dialog";
import { FormDialog } from "./form-dialog";
import { CivilianPresence, VehiclePresence } from "./in-game-badge";
import { FilterSelect, inAddress, RecordList, RecordRow, RowDate, SearchInput } from "./record-list";
import { boloSubject } from "./shared";

export function BolosPage() {
  const { capabilities } = useCad();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParamState("q", "", inAddress);
  const [statusParam, setStatus] = useSearchParamState("status", "active", inAddress);
  const [typeParam, setType] = useSearchParamState("type", "all", inAddress);
  const [adding, setAdding] = useState(false);
  const status = statusParam === "all" ? "all" : "active";
  const type = typeParam === "person" || typeParam === "vehicle" ? typeParam : "all";

  const query = useQuery({
    queryKey: ["cad", "bolos", { status, type }],
    queryFn: () => api.listBolos({ status, type: type === "all" ? undefined : type }),
    placeholderData: keepPreviousData
  });
  const needle = search.trim().toLowerCase();
  const bolos = useMemo(
    () =>
      query.data?.filter((bolo) =>
        [bolo.title, bolo.reason, bolo.description, boloSubject(bolo)].some((text) =>
          text?.toLowerCase().includes(needle)
        )
      ),
    [query.data, needle]
  );

  return (
    <>
      <RecordList
        title="BOLOs"
        query={query}
        items={bolos}
        limit={200}
        empty={
          needle || type !== "all"
            ? "No BOLOs match."
            : status === "active"
              ? "No BOLOs. Nobody is being looked for right now."
              : "No BOLOs yet."
        }
        actions={
          <>
            <SearchInput value={search} onChange={setSearch} label="Search BOLOs" placeholder="XFL809 or armed" />
            <FilterSelect
              label="Which BOLOs"
              value={status}
              onChange={setStatus}
              options={[
                { value: "active", label: "Active" },
                { value: "all", label: "Active and past" }
              ]}
            />
            <FilterSelect
              label="Who or what"
              value={type}
              onChange={setType}
              options={[
                { value: "all", label: "Everything" },
                { value: "person", label: "People" },
                { value: "vehicle", label: "Vehicles" }
              ]}
            />
            {capabilities.canManageBolos ? <Button onClick={() => setAdding(true)}>Put out BOLO</Button> : null}
          </>
        }
      >
        {(bolo) => (
          <RecordRow
            to={paths.bolo(bolo.id)}
            title={bolo.title}
            detail={[boloSubject(bolo), bolo.reason].filter(Boolean).join(". ")}
          >
            {bolo.type === "person" ? (
              <CivilianPresence robloxUserId={bolo.subject.ownerRobloxUserId} />
            ) : bolo.subject.vehiclePlate ? (
              <VehiclePresence plate={bolo.subject.vehiclePlate} />
            ) : null}
            {bolo.active && !bolo.expired ? null : (
              <span className="text-sm text-muted-foreground">{bolo.active ? "Expired" : "Called off"}</span>
            )}
            <RowDate>{formatDate(bolo.createdAt)}</RowDate>
          </RecordRow>
        )}
      </RecordList>

      <FormDialog open={adding} onClose={() => setAdding(false)} title="Put out BOLO">
        <BoloForm onSaved={(bolo) => navigate(paths.bolo(bolo.id))} onCancel={() => setAdding(false)} />
      </FormDialog>
    </>
  );
}
