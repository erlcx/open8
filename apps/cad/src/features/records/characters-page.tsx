import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearchParamState } from "@open8/app-shell";
import { Button, PersonAvatar } from "@open8/ui";

import { api } from "../../lib/api";
import { paths } from "../../lib/paths";
import { useDebounced } from "../../lib/use-debounced";
import { useCad } from "../shell/cad-context";
import { CivilianForm } from "./civilian-form-dialog";
import { FormDialog } from "./form-dialog";
import { CivilianPresence } from "./in-game-badge";
import { inAddress, RecordList, RecordRow, SearchInput } from "./record-list";
import { DangerBadge } from "./shared";

export function CharactersPage() {
  const { capabilities } = useCad();
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParamState("q", "", inAddress);
  const [adding, setAdding] = useState(false);
  const wanted = useDebounced(search.trim());

  const query = useQuery({
    queryKey: ["cad", "civilians", wanted],
    queryFn: () => api.searchCivilians(wanted || undefined),
    placeholderData: keepPreviousData
  });

  return (
    <>
      <RecordList
        title="Characters"
        query={query}
        items={query.data?.characters}
        limit={100}
        empty={
          wanted
            ? "No characters with that name."
            : "No characters yet. They show up here once members create them."
        }
        actions={
          <>
            <SearchInput value={search} onChange={setSearch} label="Search characters by name" placeholder="Tariq Okafor" />
            {capabilities.canManageCivilians ? (
              <Button onClick={() => setAdding(true)} disabled={!query.data}>
                Add character
              </Button>
            ) : null}
          </>
        }
      >
        {(character) => (
          <RecordRow
            to={paths.character(character.id)}
            lead={<PersonAvatar name={character.displayName} src={character.idPhotoUrl} />}
            title={character.displayName}
            detail={`Played by ${character.owner.displayName}`}
          >
            <CivilianPresence robloxUserId={character.owner.robloxUserId} />
            {character.hasWarrant ? <DangerBadge>Wanted</DangerBadge> : null}
            {character.hasBolo ? <DangerBadge>BOLO</DangerBadge> : null}
          </RecordRow>
        )}
      </RecordList>

      <FormDialog open={adding} onClose={() => setAdding(false)} title="Add character">
        <CivilianForm
          fields={query.data?.fields ?? []}
          onSaved={(character) => navigate(paths.character(character.id))}
          onCancel={() => setAdding(false)}
        />
      </FormDialog>
    </>
  );
}
