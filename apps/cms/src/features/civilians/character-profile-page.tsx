import { useNavigate, useParams } from "react-router-dom";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  PersonAvatar,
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
import { BackLink } from "../../components/back-link";
import { MemberLink } from "../../components/member-link";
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
}

function CharacterProfile({
  character,
  fields,
  viewerMembershipId,
  canManageRecords
}: CharacterProfileProps) {
  const isOwn = character.membershipId === viewerMembershipId;
  const canEditCharacter = isOwn || canManageRecords;

  const { viewer } = useCommunityContext();
  const { owner } = character;

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={<BackLink to="/characters">{viewer.canReadRecords ? "Characters" : "My characters"}</BackLink>}
        icon={<PersonAvatar size="lg" name={character.displayName} src={character.idPhotoUrl} />}
        title={character.displayName}
        description={
          isOwn ? (
            "Your character"
          ) : owner ? (
            <>
              Played by{" "}
              <MemberLink slug={owner.slug ?? owner.membershipId} className="font-medium text-foreground">
                {owner.displayName}
              </MemberLink>
            </>
          ) : undefined
        }
        actions={
          canEditCharacter ? (
            <>
              <DeleteCharacterButton character={character} />
              <CharacterFormDialog
                fields={fields}
                character={character}
                canManageRecords={canManageRecords}
                viewerMembershipId={viewerMembershipId}
                trigger={<Button variant="outline">Edit</Button>}
              />
            </>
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
          {fields.length === 0 ? (
            <EmptyState title="Nothing to show besides the name" />
          ) : (
            <Card className="p-5">
              <CustomFieldList fields={fields} values={character.values} />
            </Card>
          )}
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
    navigate("/characters");
  }

  return (
    <>
      <Button
        variant="ghost"
        onClick={() =>
          confirm({
            title: `Remove ${character.displayName}?`,
            description:
              "Their vehicles, licenses and records go with them.",
            confirmLabel: "Remove character",
            destructive: true,
            onConfirm: handleDelete
          })
        }
      >
        Remove
      </Button>
      {dialog}
    </>
  );
}
