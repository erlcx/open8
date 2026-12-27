import { useState } from "react";
import { Sparkles } from "lucide-react";
import type { BuiltInDatasetKind, FirstClassRecordType } from "@openten8/types";
import {
  Badge,
  Button,
  Card,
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
} from "@openten8/ui";

import type {
  ApplyTemplateResult,
  Template,
  TemplateCategory,
  TemplateFieldPreview
} from "../../lib/api";
import { errorMessage, isForbidden } from "@openten8/api-client";
import { useApplyTemplate, useTemplates } from "../../lib/templates";
import { DATASET_KIND_LABELS } from "./dataset-meta";
import { FIELD_TYPE_LABELS } from "./field-meta";

interface TemplatePickerDialogProps {
  category: TemplateCategory;
  /** Restrict record-field templates to one record type. */
  recordType?: FirstClassRecordType;
  /** Restrict dataset templates to one built-in kind. */
  datasetKind?: BuiltInDatasetKind;
  trigger?: React.ReactNode;
  /** Runs after a successful apply (e.g. navigate to a created license type). */
  onApplied?: (result: ApplyTemplateResult) => void;
}

const CATEGORY_COPY: Record<TemplateCategory, { title: string; description: string }> = {
  record_fields: {
    title: "Start from a template",
    description:
      "Templates add editable starter fields you can customize or remove. Starting from empty stays available, and applying never overwrites fields you've already added."
  },
  license_type: {
    title: "New from a template",
    description:
      "Each template creates a license type with editable starter fields you can customize or remove. You can also build one from scratch."
  },
  dataset: {
    title: "Seed from a template",
    description:
      "Templates add editable starter entries you can customize or remove. Applying skips any entry already present, so it never overwrites your edits."
  }
};

export function TemplatePickerDialog({
  category,
  recordType,
  datasetKind,
  trigger,
  onApplied
}: TemplatePickerDialogProps) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const query = useTemplates({ enabled: open });
  const apply = useApplyTemplate();

  const copy = CATEGORY_COPY[category];

  const templates = (query.data ?? []).filter((template) => {
    if (template.category !== category) return false;
    if (template.category === "record_fields" && recordType) return template.recordType === recordType;
    if (template.category === "dataset" && datasetKind) return template.datasetKind === datasetKind;
    return true;
  });

  function handleApply(template: Template) {
    apply.mutate(template.key, {
      onSuccess: (result) => {
        const detail =
          result.skipped > 0
            ? `Added ${result.seeded}, skipped ${result.skipped} already present`
            : `Added ${result.seeded}`;
        toast({ title: `Applied ${template.name} — ${detail.toLowerCase()}`, variant: "success" });
        setOpen(false);
        onApplied?.(result);
      },
      onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline">
            <Sparkles aria-hidden />
            {category === "license_type" ? "New from template" : "Use a template"}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <Stack gap="md">
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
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
            <EmptyState
              icon={<Sparkles aria-hidden />}
              title="No templates available"
              description="There are no starter templates for this yet."
            />
          ) : (
            <Stack gap="sm">
              {templates.map((template) => (
                <TemplateCard
                  key={template.key}
                  template={template}
                  applying={apply.isPending && apply.variables === template.key}
                  disabled={apply.isPending}
                  onApply={() => handleApply(template)}
                />
              ))}
            </Stack>
          )}
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

function TemplateCard({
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
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-foreground">{template.name}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{template.description}</p>
        </div>
        <Button size="sm" onClick={onApply} loading={applying} disabled={disabled && !applying}>
          Apply
        </Button>
      </div>
      <div className="mt-3">
        {template.category === "dataset" ? (
          <DatasetPreview template={template} />
        ) : (
          <FieldPreview fields={template.fields} />
        )}
      </div>
    </Card>
  );
}

function FieldPreview({ fields }: { fields: TemplateFieldPreview[] }) {
  if (fields.length === 0) {
    return <p className="text-xs text-muted-foreground">No fields.</p>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {fields.map((field) => (
        <span
          key={field.key}
          className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs"
        >
          <span className="text-foreground">{field.label}</span>
          {field.required ? (
            <span className="text-destructive" aria-label="Required">
              *
            </span>
          ) : null}
          <span className="text-muted-foreground">
            {FIELD_TYPE_LABELS[field.type]}
            {field.lookup ? ` → ${DATASET_KIND_LABELS[field.lookup.datasetKind]}` : ""}
          </span>
        </span>
      ))}
    </div>
  );
}

function DatasetPreview({ template }: { template: Extract<Template, { category: "dataset" }> }) {
  const sample = template.entries
    .slice(0, 4)
    .map((entry) => {
      const code = entry[template.dedupeKey];
      const secondary = Object.entries(entry).find(
        ([key, value]) => key !== template.dedupeKey && typeof value === "string"
      )?.[1];
      return [code, secondary].filter(Boolean).join(" — ");
    })
    .filter(Boolean);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="neutral">
        {template.entries.length} {template.entries.length === 1 ? "entry" : "entries"}
      </Badge>
      {sample.length > 0 ? (
        <span className="text-xs text-muted-foreground">
          {sample.join(", ")}
          {template.entries.length > sample.length ? ", …" : ""}
        </span>
      ) : null}
    </div>
  );
}
