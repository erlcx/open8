import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearchParamState } from "@open8/app-shell";
import { Button } from "@open8/ui";

import { api } from "../../lib/api";
import { paths } from "../../lib/paths";
import { useDebounced } from "../../lib/use-debounced";
import { useCad } from "../shell/cad-context";
import { FormDialog } from "./form-dialog";
import { inAddress, RecordList, SearchInput } from "./record-list";
import { VehicleForm } from "./vehicle-form-dialog";
import { VehicleRow } from "./vehicle-row";

export function VehiclesPage() {
  const { capabilities } = useCad();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParamState("q", "", inAddress);
  const [adding, setAdding] = useState(false);
  const wanted = useDebounced(search.trim());

  const query = useQuery({
    queryKey: ["cad", "vehicles", wanted],
    queryFn: () => api.searchVehicles({ search: wanted || undefined }),
    placeholderData: keepPreviousData
  });

  return (
    <>
      <RecordList
        title="Vehicles"
        query={query}
        items={query.data?.vehicles}
        limit={100}
        empty={wanted ? "No vehicles match. Try part of the plate." : "No vehicles registered yet."}
        actions={
          <>
            <SearchInput
              value={search}
              onChange={setSearch}
              label="Search vehicles by plate, owner or looks"
              placeholder="XFL809 or red BMW"
            />
            {capabilities.canManageVehicles ? (
              <Button onClick={() => setAdding(true)} disabled={!query.data}>
                Register vehicle
              </Button>
            ) : null}
          </>
        }
      >
        {(vehicle) => (
          <VehicleRow vehicle={vehicle} fields={query.data!.fields} owner={vehicle.character.displayName} hasBolo={vehicle.hasBolo} />
        )}
      </RecordList>

      <FormDialog open={adding} onClose={() => setAdding(false)} title="Register vehicle">
        <VehicleForm
          fields={query.data?.fields ?? []}
          onSaved={(vehicle) => navigate(paths.vehicle(vehicle.id))}
          onCancel={() => setAdding(false)}
        />
      </FormDialog>
    </>
  );
}
