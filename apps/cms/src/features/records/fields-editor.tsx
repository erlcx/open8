import { ChevronDown, ChevronUp, Pencil, Trash2 } from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast
} from "@open8/ui";

import type { DatasetListItem, FieldDefinition } from "../../lib/api";
import { useDeleteField, useReorderFields, type FieldScopeRef } from "../../lib/field-schema";
import { errorMessage } from "@open8/api-client";
import { useConfirm } from "../../lib/use-confirm";
import { FieldFormDialog } from "./field-form-dialog";
import { FIELD_NOUNS, FIELD_TYPE_LABELS, configSummary, type FieldNoun } from "./field-meta";

interface FieldsEditorProps {
  scope: FieldScopeRef;
  fields: FieldDefinition[];
  /** Datasets, for resolving lookup binding names in config summaries. */
  datasets: DatasetListItem[];
  canManage: boolean;
  /** What these are called here. Applications call them questions; see {@link FIELD_NOUNS}. */
  noun?: FieldNoun;
}

/**
 * The custom-field schema editor: an ordered list of field definitions with
 * reorder, edit, and remove. Shared by record-type configuration, the dataset
 * "Fields" tab, license types and application forms — the {@link FieldScopeRef}
 * and the {@link FieldNoun} are the only differences.
 */
export function FieldsEditor({
  scope,
  fields,
  datasets,
  canManage,
  noun = "field"
}: FieldsEditorProps) {
  const words = FIELD_NOUNS[noun];
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const reorder = useReorderFields(scope);
  const remove = useDeleteField(scope);

  const ordered = [...fields].sort((a, b) => a.position - b.position);

  function move(index: number, direction: -1 | 1) {
    const next = [...ordered];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    reorder.mutate(
      next.map((field) => field.id),
      { onError: (error) => toast({ title: errorMessage(error), variant: "destructive" }) }
    );
  }

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleDelete(field: FieldDefinition) {
    await remove.mutateAsync(field.id);
    toast({ title: `Removed ${field.label}`, variant: "success" });
  }

  if (ordered.length === 0) {
    return (
      <EmptyState
        title={words.emptyTitle}
        action={
          canManage ? (
            <FieldFormDialog
              scope={scope}
              existingFields={fields}
              noun={noun}
            />
          ) : undefined
        }
      />
    );
  }

  return (
    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{words.one}</TableHead>
            <TableHead className="hidden sm:table-cell">Type</TableHead>
            {canManage ? (
              <TableHead className="w-px">
                <span className="sr-only">Actions</span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {ordered.map((field, index) => {
            const type = [FIELD_TYPE_LABELS[field.type], configSummary(field, datasets)]
              .filter(Boolean)
              .join(", ");
            return (
              <TableRow key={field.id}>
                <TableCell>
                  <span className="font-semibold">{field.label}</span>
                  {field.required ? <span className="ml-2 text-muted-foreground">Required</span> : null}
                  <span className="block text-muted-foreground sm:hidden">{type}</span>
                  {field.helpText ? (
                    <span className="block text-[13px] text-muted-foreground">{field.helpText}</span>
                  ) : null}
                </TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">{type}</TableCell>
                {canManage ? (
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      <IconButton
                        size="sm"
                        variant="ghost"
                        label={`Move ${field.label} up`}
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                      >
                        <ChevronUp />
                      </IconButton>
                      <IconButton
                        size="sm"
                        variant="ghost"
                        label={`Move ${field.label} down`}
                        disabled={index === ordered.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        <ChevronDown />
                      </IconButton>
                      <FieldFormDialog
                        scope={scope}
                        existingFields={fields}
                        noun={noun}
                        field={field}
                        trigger={
                          <IconButton size="sm" variant="ghost" label={`Edit ${field.label}`}>
                            <Pencil />
                          </IconButton>
                        }
                      />
                      {field.system ? null : (
                        <IconButton
                          size="sm"
                          variant="ghost"
                          label={`Delete ${field.label}`}
                          onClick={() =>
                            confirm({
                              title: `Delete ${field.label}?`,
                              description: "What people already filled in for it stops showing.",
                              confirmLabel: `Delete ${field.label}`,
                              destructive: true,
                              onConfirm: () => handleDelete(field)
                            })
                          }
                        >
                          <Trash2 />
                        </IconButton>
                      )}
                    </div>
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {canManage ? (
        <div className="border-t border-border px-5 py-3">
          <FieldFormDialog
            scope={scope}
            existingFields={fields}
            noun={noun}
            trigger={
              <Button size="sm" variant="outline">
                {words.add}
              </Button>
            }
          />
        </div>
      ) : null}
      {dialog}
    </Card>
  );
}
