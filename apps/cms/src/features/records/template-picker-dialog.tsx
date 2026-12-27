import { useState } from "react";
import type { BuiltInDatasetKind, FirstClassRecordType } from "@open8/types";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  EmptyState,
  ErrorState,
  LoadingState,
  Stack,
  useToast
} from "@open8/ui";

import type { ApplyTemplateResult, Template, TemplateCategory } from "../../lib/api";
import { errorMessage, isForbidden } from "@open8/api-client";
import { useApplyTemplate, useTemplates } from "../../lib/templates";

interface TemplatePickerDialogProps {
  category: TemplateCategory;
  /** Restrict record-field templates to one record type. */
  recordType?: FirstClassRecordType;
  /** Restrict dataset templates to one built-in kind. */
  datasetKind?: BuiltInDatasetKind;
  /** Runs after a successful apply (e.g. navigate to a created license type). */
  onApplied?: (result: ApplyTemplateResult) => void;
}

const DESCRIPTIONS: Record<TemplateCategory, string> = {
  record_fields: "Adds the fields below. Fields you already have stay as they are.",
  license_type: "Makes a new license type with these fields. You can change them after.",
  dataset: "Adds the entries below. Entries you already have stay as they are."
};

export function TemplatePickerDialog({
  category,
  recordType,
  datasetKind,
  onApplied
}: TemplatePickerDialogProps) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const query = useTemplates({ enabled: open });
  const apply = useApplyTemplate();

  const templates = (query.data ?? []).filter((template) => {
    if (template.category !== category) return false;
    if (template.category === "record_fields" && recordType) return template.recordType === recordType;
    if (template.category === "dataset" && datasetKind) return template.datasetKind === datasetKind;
    return true;
  });

  function handleApply(template: Template) {
    apply.mutate(template.key, {
      onSuccess: (result) => {
        toast({
          title: `Added ${result.seeded} from ${template.name}`,
          description: result.skipped > 0 ? `You already had the other ${result.skipped}.` : undefined,
          variant: "success"
        });
        setOpen(false);
        onApplied?.(result);
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Use a template</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <Stack gap="md">
          <DialogHeader>
            <DialogTitle>Use a template</DialogTitle>
            <DialogDescription>{DESCRIPTIONS[category]}</DialogDescription>
          </DialogHeader>

          {query.isPending ? (
            <LoadingState label="Loading templates…" />
          ) : query.isError ? (
            isForbidden(query.error) ? (
              <ErrorState title="No access" description="You don't have permission to use templates." />
            ) : (
              <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
            )
          ) : templates.length === 0 ? (
            <EmptyState title="There's no template for this" />
          ) : (
            <div className="divide-y divide-border">
              {templates.map((template) => (
                <TemplateRow
                  key={template.key}
                  template={template}
                  applying={apply.isPending && apply.variables === template.key}
                  disabled={apply.isPending}
                  onApply={() => handleApply(template)}
                />
              ))}
            </div>
          )}
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

function TemplateRow({
  template,
  applying,
  disabled,
  onApply
}: {
  template: Template;
  applying: boolean;
  disabled: boolean;
  onApply: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-4 last:pb-0">
      <div className="min-w-0">
        <p className="font-semibold">{template.name}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {template.category === "dataset"
            ? `${template.entries.length} entries, like ${sampleEntries(template)}`
            : template.fields.map((field) => field.label).join(", ")}
        </p>
      </div>
      <Button size="sm" variant="secondary" onClick={onApply} loading={applying} disabled={disabled && !applying}>
        Use
      </Button>
    </div>
  );
}

/** "PC 1001 Speeding, PC 1002 Reckless Driving". */
function sampleEntries(template: Extract<Template, { category: "dataset" }>) {
  return template.entries
    .slice(0, 3)
    .map((entry) => {
      const name = Object.entries(entry).find(
        ([key, value]) => key !== template.dedupeKey && typeof value === "string"
      )?.[1];
      return [entry[template.dedupeKey], name].filter(Boolean).join(" ");
    })
    .join(", ");
}
