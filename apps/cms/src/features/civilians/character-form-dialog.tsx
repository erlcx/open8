import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Plus, UserRound } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Combobox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  Stack,
  useToast
} from "@openten8/ui";

import { api, type Character, type FieldDefinition } from "../../lib/api";
import { CommunityImagePicker } from "@openten8/ui";
import { useCreateCharacter, useUpdateCharacter } from "../../lib/characters";
import { useMembers } from "../../lib/members";
import { errorMessage } from "@openten8/api-client";
import { FieldValueForm, type FieldValues } from "../records/field-value-form";

interface CharacterFormDialogProps {
  fields: FieldDefinition[];
  /** When provided, edits this character instead of registering one. */
  character?: Character;
  /** Staff who can manage records may register on another member's behalf. */
  canManageRecords: boolean;
  /** The viewer's own membership id — the default owner when registering. */
  viewerMembershipId: string;
  trigger?: React.ReactNode;
}

export function CharacterFormDialog({
  fields,
  character,
  canManageRecords,
  viewerMembershipId,
  trigger
}: CharacterFormDialogProps) {
  const isEdit = Boolean(character);
  const { toast } = useToast();
  const create = useCreateCharacter();
  const update = useUpdateCharacter(character?.id ?? "");
  const mutation = isEdit ? update : create;

  const [open, setOpen] = useState(false);
  const [displayName, setDisplayName] = useState(character?.displayName ?? "");
  const [idPhotoUrl, setIdPhotoUrl] = useState<string | null>(character?.idPhotoUrl ?? null);
  const [membershipId, setMembershipId] = useState(character?.membershipId ?? viewerMembershipId);

  // Copies the owner's Roblox headshot into our CDN rather than linking Roblox's
  // URL, so the ID photo survives them changing their avatar later.
  const robloxAvatar = useMutation({
    mutationFn: (owner: string) => api.importRobloxAvatar(owner),
    onSuccess: (result) => setIdPhotoUrl(result.url),
    onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
  });
  const [values, setValues] = useState<FieldValues>(character?.values ?? {});

  // Only loaded when a manager registers a new character on someone's behalf.
  const showOwnerPicker = !isEdit && canManageRecords;
  const members = useMembers({}, { enabled: showOwnerPicker });
  const ownerOptions = useMemo(
    () =>
      (members.data ?? []).map((member) => ({
        value: member.id,
        label: member.displayName ?? member.account.displayName,
        iconUrl: member.account.imageUrl
      })),
    [members.data]
  );

  function reset() {
    setDisplayName(character?.displayName ?? "");
    setIdPhotoUrl(character?.idPhotoUrl ?? null);
    setMembershipId(character?.membershipId ?? viewerMembershipId);
    setValues(character?.values ?? {});
    mutation.reset();
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const name = displayName.trim();
    if (!name) return;

    if (isEdit && character) {
      update.mutate(
        { displayName: name, idPhotoUrl, values },
        {
          onSuccess: () => {
            toast({ title: "Character updated", variant: "success" });
            handleOpenChange(false);
          }
        }
      );
    } else {
      create.mutate(
        {
          displayName: name,
          idPhotoUrl,
          values,
          membershipId: showOwnerPicker ? membershipId : undefined
        },
        {
          onSuccess: () => {
            toast({ title: "Character registered", variant: "success" });
            handleOpenChange(false);
          }
        }
      );
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus aria-hidden />
            Register character
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="md">
            <DialogHeader>
              <DialogTitle>{isEdit ? "Edit character" : "Register a character"}</DialogTitle>
              <DialogDescription>
                {isEdit
                  ? "Update this character's details."
                  : "Register an in-character person into this community."}
              </DialogDescription>
            </DialogHeader>

            {mutation.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save character</AlertTitle>
                <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
              </Alert>
            ) : null}

            {showOwnerPicker ? (
              <Field required>
                <FieldLabel>Owner</FieldLabel>
                <Combobox
                  options={ownerOptions}
                  value={membershipId}
                  onChange={setMembershipId}
                  placeholder={members.isPending ? "Loading members…" : "Choose a member"}
                  searchPlaceholder="Search members"
                  emptyText="No members"
                  disabled={members.isPending}
                  aria-label="Character owner"
                />
              </Field>
            ) : null}

            <Field required>
              <FieldLabel>Display name</FieldLabel>
              <FieldControl>
                <Input
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="John Doe"
                  maxLength={120}
                  required
                />
              </FieldControl>
            </Field>

            <Field>
              <FieldLabel>ID photo</FieldLabel>
              <CommunityImagePicker
                api={api}
                scope="character_photo"
                subjectType="character"
                subjectId={character?.id ?? null}
                value={idPhotoUrl}
                onChange={setIdPhotoUrl}
              />
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={robloxAvatar.isPending}
                  disabled={!membershipId}
                  onClick={() => robloxAvatar.mutate(membershipId)}
                >
                  {!robloxAvatar.isPending ? <UserRound aria-hidden /> : null}
                  Use Roblox avatar
                </Button>
              </div>
            </Field>

            <FieldValueForm fields={fields} values={values} onChange={setValues} />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" loading={mutation.isPending}>
                {isEdit ? "Save changes" : "Register character"}
              </Button>
            </DialogFooter>
          </Stack>
        </form>
      </DialogContent>
    </Dialog>
  );
}
