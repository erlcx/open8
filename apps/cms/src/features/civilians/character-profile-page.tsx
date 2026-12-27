import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import {
  Button,
  Card,
  ErrorState,
  EntityIcon,
  Forbidden,
  LoadingState,
  PageHeader,
  Stack,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast
} from "@open8/ui";

import type { Character, FieldDefinition } from "../../lib/api";
import { useCharacter, useDeleteCharacter } from "../../lib/characters";
import { errorMessage, isForbidden } from "@open8/api-client";
import { useCommunityContext } from "../communities/community-layout";
import { useConfirm } from "../../lib/use-confirm";
import { usePageTitle } from "../../lib/use-page-title";
import { CharacterFormDialog } from "./character-form-dialog";
import { CharacterLicensesTab } from "./character-licenses-tab";
import { CharacterRecordsTab } from "./character-records-tab";
import { CharacterVehiclesTab } from "./character-vehicles-tab";
import { CustomFieldList } from "./custom-fields";

export function CharacterProfilePage() {
  const { viewer, membership } = useCommunityContext();
  const { characterId = "" } = useParams<{ characterId: string }>();
  const query = useCharacter(characterId);
  usePageTitle(query.data?.character.displayName);

  return (
    <Stack gap="lg">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link to="/civilians">
            <ArrowLeft aria-hidden />
            Back to civilians
          </Link>
        </Button>
      </div>

      {query.isPending ? (
        <LoadingState label="Loading character…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden description="You don't have permission to view this character." />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : (
        <CharacterProfile
          character={query.data.character}
          fields={query.data.fields}
          viewerMembershipId={membership.id}
          canManageRecords={viewer.canManageRecords}
          canReadMembers={viewer.canReadMembers}
        />
      )}
    </Stack>
  );
}

interface CharacterProfileProps {
  character: Character;
  fields: FieldDefinition[];
  viewerMembershipId: string;
  canManageRecords: boolean;
  canReadMembers: boolean;
}

function CharacterProfile({
  character,
  fields,
  viewerMembershipId,
  canManageRecords,
  canReadMembers
}: CharacterProfileProps) {
  const isOwn = character.membershipId === viewerMembershipId;
  const canEditCharacter = isOwn || canManageRecords;

  // The API embeds the owner, so labelling one person no longer costs a fetch of the
  // entire member roster — and works without `members.read`.
  const ownerName = isOwn ? "You" : character.owner?.displayName ?? null;

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow="Character"
        title={
          <span className="flex items-center gap-3">
            <EntityIcon src={character.idPhotoUrl} alt="" className="size-10" />
            {character.displayName}
          </span>
        }
        description={
          isOwn ? "Registered to you." : ownerName ? `Registered to ${ownerName}.` : undefined
        }
        actions={
          canEditCharacter ? (
            <div className="flex items-center gap-2">
              <CharacterFormDialog
                fields={fields}
                character={character}
                canManageRecords={canManageRecords}
                viewerMembershipId={viewerMembershipId}
                trigger={
                  <Button variant="outline">
                    <Pencil aria-hidden />
                    Edit
                  </Button>
                }
              />
              <DeleteCharacterButton character={character} />
            </div>
          ) : canReadMembers && !isOwn ? (
            <Link
              to={`/members/${character.membershipId}`}
              className="text-sm text-muted-foreground hover:text-foreground hover:underline"
            >
              View owner
            </Link>
          ) : null
        }
      />

      <Tabs defaultValue="profile">
        <TabsList>
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="vehicles">Vehicles</TabsTrigger>
          <TabsTrigger value="licenses">Licenses</TabsTrigger>
          <TabsTrigger value="records">Records</TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <Card>
            <div className="p-5">
              {fields.length === 0 ? (
                /* Inside a card already — a bordered empty state here would be a
                   box in a box, so this stays a plain line. */
                <p className="text-sm text-muted-foreground">
                  No additional details. This community hasn't added custom character fields.
                </p>
              ) : (
                <CustomFieldList fields={fields} values={character.values} />
              )}
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="vehicles">
          <CharacterVehiclesTab
            characterId={character.id}
            canEdit={canEditCharacter}
          />
        </TabsContent>

        <TabsContent value="licenses">
          <CharacterLicensesTab
            characterId={character.id}
            canManage={canManageRecords}
          />
        </TabsContent>

        <TabsContent value="records">
          <CharacterRecordsTab
            characterId={character.id}
            canManage={canManageRecords}
          />
        </TabsContent>
      </Tabs>
    </Stack>
  );
}

function DeleteCharacterButton({ character }: { character: Character }) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const navigate = useNavigate();
  const remove = useDeleteCharacter(character.id);

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleDelete() {
    await remove.mutateAsync(undefined);
    toast({ title: `Removed ${character.displayName}`, variant: "success" });
    navigate("/civilians");
  }

  return (
    <>
      <Button
        variant="outline"
        onClick={() =>
          confirm({
            title: `Remove ${character.displayName}?`,
            description:
              "This archives the character along with its vehicles, licenses, and records.",
            confirmLabel: "Remove",
            destructive: true,
            onConfirm: handleDelete
          })
        }
      >
        <Trash2 aria-hidden />
        Remove
      </Button>
      {dialog}
    </>
  );
}
