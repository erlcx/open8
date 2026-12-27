import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Card,
  EmptyState,
  PersonAvatar,
  ErrorState,
  Forbidden,
  Input,
  LoadingState,
  PageHeader,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@open8/ui";

import type { Character, FieldDefinition } from "../../lib/api";
import { useCharacters } from "../../lib/characters";
import { errorMessage, isForbidden } from "@open8/api-client";
import { MemberLink } from "../../components/member-link";
import { useCommunityContext } from "../communities/community-layout";
import { MembersNav } from "../members/members-nav";
import { CharacterFormDialog } from "./character-form-dialog";
import { columnFields, FieldCells, FieldHeads, FieldLine } from "./custom-fields";

export function CharactersPage() {
  const { viewer, membership } = useCommunityContext();
  const canSeeAll = viewer.canReadRecords;

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");

  // Debounce the search box so each keystroke doesn't fire a request.
  useEffect(() => {
    const id = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  const query = useCharacters({ search: search || undefined });
  const fields = query.data?.fields ?? [];
  const characters = query.data?.characters ?? [];
  const columns = columnFields(fields, characters, 3);

  const register = (
    <CharacterFormDialog
      fields={fields}
      canManageRecords={viewer.canManageRecords}
      viewerMembershipId={membership.id}
    />
  );
  const isEmpty = query.data !== undefined && characters.length === 0 && !search;

  return (
    <Stack gap="lg">
      <PageHeader
        title={canSeeAll ? "Characters" : "My characters"}
        count={query.data ? characters.length : undefined}
        actions={
          isEmpty ? null : (
            <>
              <Input
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Marcus Bell"
                className="w-full sm:w-60"
                aria-label="Search characters"
              />
              {query.data ? register : null}
            </>
          )
        }
      />

      {canSeeAll ? <MembersNav view="characters" /> : null}

      {query.isPending ? (
        <LoadingState label="Loading characters…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden description="You don't have permission to view these characters." />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : characters.length === 0 ? (
        search ? (
          <EmptyState title={`Nobody called “${search}”`} />
        ) : (
          <EmptyState
            title="No characters yet"
            description="A character is who you play when you're not on duty."
            action={register}
          />
        )
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <FieldHeads columns={columns} />
                {canSeeAll ? <TableHead className="hidden sm:table-cell">Played by</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {characters.map((character) => (
                <CharacterRow
                  key={character.id}
                  character={character}
                  columns={columns}
                  showOwner={canSeeAll}
                />
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}

function CharacterRow({
  character,
  columns,
  showOwner
}: {
  character: Character;
  columns: FieldDefinition[];
  showOwner: boolean;
}) {
  const { owner } = character;
  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/characters/${character.id}`}
          className="group flex items-center gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PersonAvatar name={character.displayName} src={character.idPhotoUrl} />
          <span className="min-w-0">
            <span className="block font-semibold group-hover:underline">{character.displayName}</span>
            <FieldLine columns={columns} values={character.values} />
          </span>
        </Link>
      </TableCell>
      <FieldCells columns={columns} values={character.values} />
      {showOwner ? (
        <TableCell className="hidden text-muted-foreground sm:table-cell">
          {owner ? <MemberLink slug={owner.slug ?? owner.membershipId}>{owner.displayName}</MemberLink> : null}
        </TableCell>
      ) : null}
    </TableRow>
  );
}
