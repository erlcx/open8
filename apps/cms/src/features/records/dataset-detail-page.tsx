import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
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
  Input,
  LoadingState,
  PageHeader,
  Pagination,
  SaveBar,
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
  cn,
  useToast
} from "@open8/ui";

import type { DatasetDetail } from "../../lib/api";
import { useDataset, useDatasets, useDeleteDataset, useUpdateDataset } from "../../lib/datasets";
import { errorMessage, isForbidden } from "@open8/api-client";
import { BackLink } from "../../components/back-link";
import { DeleteSection } from "../../components/delete-section";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { useSearchParamState } from "../../lib/use-search-param";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import { FieldLine } from "../civilians/custom-fields";
import { useCommunityContext } from "../communities/community-layout";
import { entryLabel } from "./entry-label";
import { EntryFormDialog } from "./entry-form-dialog";
import { FieldsEditor } from "./fields-editor";
import { FieldValueDisplay, formatFieldValue, isEmpty } from "./field-value-display";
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
  const [tab, setTab] = useSearchParamState("tab", "entries", { replace: true });

  if (!viewer.canReadDatasets) {
    return (
      <Forbidden description="Your ranks don't let you see the penal code and lists." />
    );
  }

  return (
    <Stack gap="lg">
      {query.data ? (
        <PageHeader
          breadcrumb={<BackLink to="/settings/lists">Penal code and lists</BackLink>}
          title={query.data.name}
          description={query.data.description}
        />
      ) : null}

      {query.isPending ? (
        <LoadingState label="Loading list…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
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
              onChooseFields={() => setTab("fields")}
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
  canManage,
  onChooseFields
}: {
  datasetRef: string;
  dataset: DatasetDetail;
  canManage: boolean;
  onChooseFields: () => void;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const fields = [...dataset.fields].sort((a, b) => a.position - b.position);

  // A penal code runs to hundreds of entries, so this finds them by any of their words.
  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return dataset.entries;
    return dataset.entries.filter((entry) =>
      fields.some((field) => formatFieldValue(field, entry.values[field.key])?.toLowerCase().includes(needle))
    );
  }, [dataset.entries, fields, search]);

  const pageCount = Math.max(1, Math.ceil(matches.length / ENTRIES_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const visible = matches.slice((currentPage - 1) * ENTRIES_PER_PAGE, currentPage * ENTRIES_PER_PAGE);

  if (fields.length === 0) {
    return (
      <EmptyState
        title="No fields yet"
        description={canManage ? "First choose what each entry holds, like a name and a phone number." : undefined}
        action={canManage ? <Button onClick={onChooseFields}>Choose fields</Button> : undefined}
      />
    );
  }

  const add = canManage ? (
    <div className="flex flex-wrap gap-3">
      {dataset.kind !== "custom" ? (
        <TemplatePickerDialog category="dataset" datasetKind={dataset.kind} />
      ) : null}
      <EntryFormDialog datasetRef={datasetRef} fields={fields} />
    </div>
  ) : undefined;

  if (dataset.entries.length === 0) return <EmptyState title="No entries yet" action={add} />;

  // A field nobody filled in would only be an empty column.
  const columns = fields.filter((field) => dataset.entries.some((entry) => !isEmpty(entry.values[field.key])));
  // Two columns fit a phone. The rest of an entry goes under its second one.
  const wide = "hidden md:table-cell";
  const extra = columns.slice(2);

  return (
    <Stack gap="md">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Input
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder={entryLabel(dataset.entries[0], fields, dataset.labelFieldKey)}
          aria-label="Search entries"
          className="w-full sm:w-64"
        />
        {add}
      </div>

      {matches.length === 0 ? (
        <EmptyState title={`Nothing matches “${search.trim()}”`} />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((field, index) => (
                  <TableHead key={field.id} className={index > 1 ? wide : undefined}>
                    {field.label}
                  </TableHead>
                ))}
                {canManage ? (
                  <TableHead className="w-px">
                    <span className="sr-only">Edit</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((entry) => (
                <TableRow key={entry.id}>
                  {columns.map((field, index) => {
                    const value = entry.values[field.key];
                    return (
                      <TableCell
                        key={field.id}
                        className={cn(
                          index === 0 ? "font-semibold" : index > 1 && "text-muted-foreground",
                          index > 1 && wide
                        )}
                      >
                        {isEmpty(value) ? null : <FieldValueDisplay field={field} value={value} />}
                        {index === 1 ? <FieldLine columns={extra} values={entry.values} /> : null}
                      </TableCell>
                    );
                  })}
                  {canManage ? (
                    <TableCell className="pl-0">
                      <EntryFormDialog
                        datasetRef={datasetRef}
                        fields={fields}
                        entry={entry}
                        name={entryLabel(entry, fields, dataset.labelFieldKey)}
                      />
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {pageCount > 1 ? (
        <Pagination
          className="justify-end"
          page={currentPage}
          pageCount={pageCount}
          onPageChange={setPage}
        />
      ) : null}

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
  const navigate = useNavigate();
  const update = useUpdateDataset(datasetRef);
  const remove = useDeleteDataset(datasetRef);

  const { draft, edit, discard, dirty } = useDraft({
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
      { onSuccess: () => toast({ title: "List saved", variant: "success" }) }
    );
  }

  async function handleDelete() {
    await remove.mutateAsync(undefined);
    toast({ title: `Deleted ${dataset.name}`, variant: "success" });
    navigate("/settings/lists", alreadySaved);
  }

  return (
    <Stack gap="lg" className="max-w-2xl">
      <form onSubmit={handleSave} className="flex flex-col gap-4">
        {update.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save the list</AlertTitle>
            <AlertDescription>{errorMessage(update.error)}</AlertDescription>
          </Alert>
        ) : null}
        <Card className="flex flex-col gap-4 p-5">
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
            <FieldLabel>Call entries by</FieldLabel>
            <Select
              value={draft.labelFieldKey || LABEL_FIELD_AUTO}
              onValueChange={(value) => edit({ labelFieldKey: value === LABEL_FIELD_AUTO ? "" : value })}
            >
              <FieldControl>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
              </FieldControl>
              <SelectContent>
                <SelectItem value={LABEL_FIELD_AUTO}>The first field that's filled in</SelectItem>
                {dataset.fields.map((field) => (
                  <SelectItem key={field.id} value={field.key}>
                    {field.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>What people see when they pick an entry on a form.</FieldDescription>
          </Field>
        </Card>
        <SaveBar
          dirty={dirty}
          saving={update.isPending}
          onDiscard={discard}
          problem={draft.name.trim().length < 2 ? "Enter a name" : null}
        />
      </form>

      {dataset.kind === "custom" ? (
        <DeleteSection
          name={dataset.name}
          noun="list"
          consequence="Its fields and every entry go with it."
          onDelete={handleDelete}
        />
      ) : null}
    </Stack>
  );
}
