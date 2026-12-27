import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  CommunityImagePicker,
  Field,
  FieldControl,
  FieldLabel,
  Input,
  PanelFooter,
  useToast
} from "@openten8/ui";

import { api, type Character, type FieldDefinition, type OwnerSummary } from "../../lib/api";
import { errorMessage } from "@openten8/api-client";
import { FieldValueForm } from "./field-value-form";
import { MemberPicker } from "./pickers";

/**
 * The character register/edit form — plain content for a floating window (the CAD
 * popup model), no modal.
 */
export function CivilianForm({
  fields,
  character,
  onSaved,
  onCancel
}: {
  fields: FieldDefinition[];
  /** Edit mode when set; otherwise registers a new character on a member's behalf. */
  character?: Character;
  onSaved: (character: Character) => void;
  onCancel: () => void;
}) {
  const isEdit = Boolean(character);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [owner, setOwner] = useState<OwnerSummary | null>(null);
  const [displayName, setDisplayName] = useState(character?.displayName ?? "");
  const [idPhotoUrl, setIdPhotoUrl] = useState<string | null>(character?.idPhotoUrl ?? null);
  const [values, setValues] = useState<Record<string, unknown>>(character?.values ?? {});

  const mutation = useMutation({
    mutationFn: async () => {
      const name = displayName.trim();
      if (isEdit && character) {
        return api.updateCivilian(character.id, { displayName: name, idPhotoUrl, values });
      }
      return api.createCivilian({
        membershipId: owner!.membershipId,
        displayName: name,
        idPhotoUrl,
        values
      });
    },
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ["cad", "civilians"] });
      // The character's activity feed is an audit projection — a save writes to it.
      void queryClient.invalidateQueries({ queryKey: ["cad", "activity"] });
      if (isEdit) {
        queryClient.invalidateQueries({ queryKey: ["cad", "civilian", saved.id] });
      }
      toast({ title: isEdit ? "Character updated" : "Character registered", variant: "success" });
      onSaved(saved);
    }
  });

  const canSubmit = displayName.trim().length > 0 && (isEdit || owner !== null);

  return (
    <form
      className="flex h-full flex-col"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) mutation.mutate();
      }}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-auto p-4">
        {mutation.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save character</AlertTitle>
            <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
          </Alert>
        ) : null}

        {!isEdit ? (
          <Field required>
            <FieldLabel>Owner</FieldLabel>
            <MemberPicker value={owner} onChange={setOwner} />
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
              autoFocus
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
        </Field>

        <FieldValueForm fields={fields} values={values} onChange={setValues} />
      </div>

      <PanelFooter className="justify-end">
        <Button type="button" variant="outline" onClick={onCancel} disabled={mutation.isPending}>
          Cancel
        </Button>
        <Button type="submit" loading={mutation.isPending} disabled={!canSubmit}>
          {isEdit ? "Save changes" : "Register character"}
        </Button>
      </PanelFooter>
    </form>
  );
}
