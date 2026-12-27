import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { IdCard, Search } from "lucide-react";
import {
  Card,
  EmptyState,
  EntityIcon,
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
import { formatDate } from "../../lib/format";
import { MemberLink } from "../../components/member-link";
import { useCommunityContext } from "../communities/community-layout";
import { MemberAvatar } from "../members/member-avatar";
import { CharacterFormDialog } from "./character-form-dialog";
import { customFieldSummary } from "./custom-fields";

export function CharactersPage() {
  const { community, viewer, membership } = useCommunityContext();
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

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title={canSeeAll ? "Civilians" : "My characters"}
        description={
          canSeeAll
            ? "Characters registered across your community."
            : "The in-character people you've registered."
        }
        actions={
          query.data ? (
            <CharacterFormDialog
              fields={fields}
              canManageRecords={viewer.canManageRecords}
              viewerMembershipId={membership.id}
            />
          ) : null
        }
      />

      <div className="relative w-full sm:max-w-sm">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder="Search by name"
          className="pl-9"
          aria-label="Search characters"
        />
      </div>

      {query.isPending ? (
        <LoadingState label="Loading characters…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden description="You don't have permission to view these characters." />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : query.data.characters.length === 0 ? (
        <EmptyState
          icon={<IdCard aria-hidden />}
          title={search ? "No characters match your search" : "No characters yet"}
          description={
            search
              ? "Try a different name."
              : canSeeAll
                ? "No one has registered a character yet."
                : "Register your first character to start playing in this community."
          }
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Character</TableHead>
                {canSeeAll ? <TableHead>Owner</TableHead> : null}
                <TableHead>Details</TableHead>
                <TableHead>Registered</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.data.characters.map((character) => {
                // The API embeds the owner, so this no longer costs a full roster
                // fetch — or silently blanks out for anyone without `members.read`.
                const owner = character.owner;
                const isYou = character.membershipId === membership.id;
                return (
                  <CharacterRow
                    key={character.id}
                    character={character}
                    fields={fields}
                    showOwner={canSeeAll}
                    ownerLabel={isYou ? "You" : owner?.displayName ?? null}
                    ownerImageUrl={owner?.imageUrl ?? null}
                  />
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
    </Stack>
  );
}

interface CharacterRowProps {
  character: Character;
  fields: FieldDefinition[];
  showOwner: boolean;
  ownerLabel: string | null;
  ownerImageUrl: string | null;
}

function CharacterRow({
  character,
  fields,
  showOwner,
  ownerLabel,
  ownerImageUrl
}: CharacterRowProps) {
  const summary = customFieldSummary(fields, character.values);
  return (
    <TableRow>
      <TableCell>
        <Link
          to={`/civilians/${character.id}`}
          className="flex items-center gap-3 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <EntityIcon src={character.idPhotoUrl} alt="" className="size-8" />
          <span className="truncate font-medium text-foreground hover:underline">
            {character.displayName}
          </span>
        </Link>
      </TableCell>
      {showOwner ? (
        <TableCell className="text-sm">
          {ownerLabel ? (
            <MemberLink
              slug={character.membershipId}
              className="flex items-center gap-2 text-muted-foreground"
            >
              <MemberAvatar account={{ imageUrl: ownerImageUrl }} name={ownerLabel} size="sm" />
              <span className="truncate">{ownerLabel}</span>
            </MemberLink>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </TableCell>
      ) : null}
      <TableCell className="max-w-xs">
        <span className="block truncate text-sm text-muted-foreground">{summary || "—"}</span>
      </TableCell>
      <TableCell className="text-sm text-muted-foreground">{formatDate(character.createdAt)}</TableCell>
    </TableRow>
  );
}
