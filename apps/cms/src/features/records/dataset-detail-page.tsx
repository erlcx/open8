import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ListPlus, Pencil, Sparkles, Trash2 } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  IconButton,
  Input,
  LoadingState,
  PageHeader,
  Pagination,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast
} from "@open8/ui";

import type { DatasetDetail } from "../../lib/api";
import { useDataset, useDatasets, useDeleteDataset, useDeleteDatasetEntry, useUpdateDataset } from "../../lib/datasets";
import { errorMessage, isForbidden } from "@open8/api-client";
import { useConfirm } from "../../lib/use-confirm";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { useCommunityContext } from "../communities/community-layout";
import { DATASET_KIND_LABELS } from "./dataset-meta";
import { entryLabel } from "./entry-label";
import { EntryFormDialog } from "./entry-form-dialog";
import { FieldsEditor } from "./fields-editor";
import { FieldValueDisplay } from "./field-value-display";
import { TemplatePickerDialog } from "./template-picker-dialog";

/** Radix Select has no empty-string value, so "no explicit label field" needs a sentinel. */
const LABEL_FIELD_AUTO = "__auto__";

const ENTRIES_PER_PAGE = 25;

export function DatasetDetailPage() {
  const { viewer } = useCommunityContext();
  const { datasetRef = "" } = useParams<{ datasetRef: string }>();
  const query = useDataset(datasetRef);
  usePageTitle(query.data?.name);
  const datasets = useDatasets();

  if (!viewer.canReadDatasets) {
    return (
      <Forbidden
        requiredPermission="cms.records.datasets.read"
        description="You don't have permission to view this community's datasets."
      />
    );
  }

  return (
    <Stack gap="lg">
      <div>
        <Link
          to="/records/datasets"
          className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden className="size-4" />
          Datasets
        </Link>
        {query.data ? (
          <PageHeader
            eyebrow={DATASET_KIND_LABELS[query.data.kind]}
            title={query.data.name}
            description={query.data.description ?? undefined}
          />
        ) : null}
      </div>

      {query.isPending ? (
        <LoadingState label="Loading dataset…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden requiredPermission="cms.records.datasets.read" />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : (
        <Tabs defaultValue="entries">
          <TabsList>
            <TabsTrigger value="entries">Entries</TabsTrigger>
            <TabsTrigger value="fields">Fields</TabsTrigger>
            {viewer.canManageDatasets ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
          </TabsList>

          <TabsContent value="entries">
            <EntriesTab
              datasetRef={datasetRef}
              dataset={query.data}
              canManage={viewer.canManageDatasets}
            />
          </TabsContent>

          <TabsContent value="fields">
            <FieldsEditor
              scope={{ kind: "dataset", datasetRef }}
              fields={query.data.fields}
              datasets={datasets.data ?? []}
              canManage={viewer.canManageDatasets}
            />
          </TabsContent>

          {viewer.canManageDatasets ? (
            <TabsContent value="settings" forceMount className="data-[state=inactive]:hidden">
              <DatasetSettingsTab datasetRef={datasetRef} dataset={query.data} />
            </TabsContent>
          ) : null}
        </Tabs>
      )}
    </Stack>
  );
}

function EntriesTab({
  datasetRef,
  dataset,
  canManage
}: {
  datasetRef: string;
  dataset: DatasetDetail;
  canManage: boolean;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const remove = useDeleteDatasetEntry(datasetRef);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const fields = [...dataset.fields].sort((a, b) => a.position - b.position);

  // A dataset is the longest list in the CMS — a penal code runs to hundreds of
  // rows. Match on the entry's own label (the column a person would read out),
  // and page the rest rather than rendering the whole table at once.
  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return dataset.entries;
    return dataset.entries.filter((entry) =>
      entryLabel(entry, fields, dataset.labelFieldKey).toLowerCase().includes(needle)
    );
  }, [dataset.entries, dataset.labelFieldKey, fields, search]);

  const pageCount = Math.max(1, Math.ceil(matches.length / ENTRIES_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const visible = matches.slice((currentPage - 1) * ENTRIES_PER_PAGE, currentPage * ENTRIES_PER_PAGE);

  if (fields.length === 0) {
    return (
      <EmptyState
        icon={<ListPlus aria-hidden />}
        title="No fields defined yet"
        description={
          canManage
            ? "Add fields in the Fields tab before populating entries."
            : "This dataset has no fields configured yet."
        }
      />
    );
  }

  // Errors propagate: the confirm dialog keeps itself open and reports them.
  async function handleDelete(entryId: string) {
    await remove.mutateAsync(entryId);
    toast({ title: "Entry removed", variant: "success" });
  }

  return (
    <Stack gap="md">
      {canManage ? (
        <div className="flex justify-end gap-2">
          {dataset.kind !== "custom" ? (
            <TemplatePickerDialog
              category="dataset"
              datasetKind={dataset.kind}
              trigger={
                <Button variant="outline">
                  <Sparkles aria-hidden />
                  Seed from template
                </Button>
              }
            />
          ) : null}
          <EntryFormDialog datasetRef={datasetRef} fields={fields} />
        </div>
      ) : null}

      {dataset.entries.length > 0 ? (
        <Input
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="Search entries"
          aria-label="Search entries"
          className="sm:max-w-xs"
        />
      ) : null}

      {dataset.entries.length === 0 ? (
        <EmptyState
          icon={<ListPlus aria-hidden />}
          title="No entries yet"
          description={canManage ? "Add the first entry to this dataset." : "Entries will appear here once added."}
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <TableHeader>
              <TableRow>
                {fields.map((field) => (
                  <TableHead key={field.id}>{field.label}</TableHead>
                ))}
                {canManage ? <TableHead className="w-px text-right">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((entry) => {
                const name = entryLabel(entry, fields, dataset.labelFieldKey);
                return (
                  <TableRow key={entry.id}>
                    {fields.map((field) => (
                      <TableCell key={field.id}>
                        <FieldValueDisplay field={field} value={entry.values[field.key]} />
                      </TableCell>
                    ))}
                    {canManage ? (
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          <EntryFormDialog
                            datasetRef={datasetRef}
                            fields={fields}
                            entry={entry}
                            trigger={
                              <IconButton size="sm" variant="ghost" label={`Edit ${name}`}>
                                <Pencil />
                              </IconButton>
                            }
                          />
                          <IconButton
                            size="sm"
                            variant="ghost"
                            label={`Delete ${name}`}
                            onClick={() =>
                              confirm({
                                title: "Delete entry?",
                                description: "This permanently removes the entry from the dataset.",
                                confirmLabel: "Delete entry",
                                destructive: true,
                                onConfirm: () => handleDelete(entry.id)
                              })
                            }
                          >
                            <Trash2 />
                          </IconButton>
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {matches.length === 0 && dataset.entries.length > 0 ? (
        <EmptyState
          icon={<ListPlus aria-hidden />}
          title="No matching entries"
          description={`Nothing in this dataset matches “${search.trim()}”.`}
        />
      ) : null}

      {pageCount > 1 ? (
        <Pagination
          className="justify-end"
          page={currentPage}
          pageCount={pageCount}
          onPageChange={setPage}
        />
      ) : null}

      {dialog}
    </Stack>
  );
}

function DatasetSettingsTab({
  datasetRef,
  dataset
}: {
  datasetRef: string;
  dataset: DatasetDetail;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const navigate = useNavigate();
  const update = useUpdateDataset(datasetRef);
  const remove = useDeleteDataset(datasetRef);

  const { draft, edit, dirty } = useDraft({
    name: dataset.name,
    description: dataset.description ?? "",
    labelFieldKey: dataset.labelFieldKey ?? ""
  });
  useUnsavedChanges(dirty);

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const next = { ...draft, name: draft.name.trim(), description: draft.description.trim() };
    edit(next);
    update.mutate(
      {
        ...next,
        description: next.description || null,
        labelFieldKey: next.labelFieldKey || null
      },
      { onSuccess: () => toast({ title: "Dataset updated", variant: "success" }) }
    );
  }

  async function handleDelete() {
    await remove.mutateAsync(undefined);
    toast({ title: `Deleted ${dataset.name}`, variant: "success" });
    navigate("/records/datasets", alreadySaved);
  }

  return (
    <Stack gap="lg">
      <Card>
        <form onSubmit={handleSave} className="p-5">
          <Stack gap="md">
            {update.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save dataset</AlertTitle>
                <AlertDescription>{errorMessage(update.error)}</AlertDescription>
              </Alert>
            ) : null}
            <Field required>
              <FieldLabel>Name</FieldLabel>
              <FieldControl>
                <Input
                  value={draft.name}
                  onChange={(event) => edit({ name: event.target.value })}
                  maxLength={120}
                  required
                />
              </FieldControl>
            </Field>
            <Field>
              <FieldLabel>Description</FieldLabel>
              <FieldControl>
                <Textarea
                  value={draft.description}
                  onChange={(event) => edit({ description: event.target.value })}
                  rows={2}
                  maxLength={1000}
                />
              </FieldControl>
            </Field>
            <Field>
              <FieldLabel>Dropdown label</FieldLabel>
              <FieldControl>
                <Select
                  value={draft.labelFieldKey || LABEL_FIELD_AUTO}
                  onValueChange={(value) =>
                    edit({ labelFieldKey: value === LABEL_FIELD_AUTO ? "" : value })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={LABEL_FIELD_AUTO}>First filled field</SelectItem>
                    {dataset.fields.map((field) => (
                      <SelectItem key={field.id} value={field.key}>
                        {field.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FieldControl>
              <FieldDescription>
                Which field identifies an entry wherever this dataset is picked from — a
                lookup field's dropdown, for one. Pick the column a person would read out.
              </FieldDescription>
            </Field>
            <div className="flex justify-end">
              <Button type="submit" loading={update.isPending} disabled={!dirty}>
                Save changes
              </Button>
            </div>
          </Stack>
        </form>
      </Card>

      {dataset.kind === "custom" ? (
        <Card className="border-destructive/40">
          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-foreground">Delete this dataset</p>
              <p className="text-sm text-muted-foreground">Removes the dataset and all its entries.</p>
            </div>
            <Button
              variant="destructive"
              className="sm:shrink-0"
              onClick={() =>
                confirm({
                  title: `Delete ${dataset.name}?`,
                  description: "This permanently removes the dataset, its fields, and every entry.",
                  confirmLabel: "Delete dataset",
                  destructive: true,
                  onConfirm: handleDelete
                })
              }
            >
              <Trash2 aria-hidden />
              Delete dataset
            </Button>
          </div>
        </Card>
      ) : null}

      {dialog}
    </Stack>
  );
}
