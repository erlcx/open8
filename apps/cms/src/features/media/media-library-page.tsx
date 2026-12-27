import { useEffect, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  Field,
  FieldControl,
  FieldLabel,
  Forbidden,
  Grid,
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
  withImageSize
} from "@open8/ui";
import { imageScopeCatalog, type ImageScope } from "@open8/types";

import type { MediaLibraryImage, ScopedDefault } from "../../lib/api";
import { errorMessage } from "@open8/api-client";
import { useArchiveScopedImage, useMediaLibrary, useUpdateScopedImage } from "../../lib/media";
import { formatDate } from "../../lib/format";
import { usePageParam, useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";

const scopeLabel = new Map<ImageScope, string>(imageScopeCatalog.map((s) => [s.key, s.label]));
const scopeSensitive = new Map<ImageScope, boolean>(imageScopeCatalog.map((s) => [s.key, s.sensitive]));

export function MediaLibraryPage() {
  const { viewer } = useCommunityContext();
  const [tab, setTab] = useSearchParamState("tab", "uploads");
  const [scope, setScope] = useSearchParamState("scope", "all");
  const [search, setSearch] = useSearchParamState("q", "", { replace: true });
  // 1-indexed in the URL like every other paged screen; the API is 0-indexed.
  const [page, setPage] = usePageParam();
  const [searchInput, setSearchInput] = useState(search);
  const [debounced, setDebounced] = useState(search);
  const [editing, setEditing] = useState<MediaLibraryImage | null>(null);
  const [archiving, setArchiving] = useState<MediaLibraryImage | null>(null);

  // Debounced like the member and character searches — a request per keystroke
  // against an image library is a lot of round trips for nothing.
  useEffect(() => {
    const next = searchInput.trim();
    if (next === debounced) return;
    const id = setTimeout(() => {
      setDebounced(next);
      setSearch(next);
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput, debounced, setSearch, setPage]);

  const query = useMediaLibrary(
    {
      scope: scope === "all" ? undefined : (scope as ImageScope),
      q: debounced || undefined,
      page: page - 1
    },
    { enabled: viewer.canManageMedia }
  );
  const archive = useArchiveScopedImage();
  const { toast } = useToast();
  const data = query.data;

  // Archiving the last row on a page (or tightening a filter) can empty a non-first
  // page; step back so the user never lands on a dead page with no way out. Runs
  // before any early return so the hook order stays stable across renders.
  useEffect(() => {
    if (data && data.images.length === 0 && page > 1 && !debounced) {
      setPage(page - 1);
    }
  }, [data, page, debounced, setPage]);

  if (!viewer.canManageMedia) {
    return (
      <Forbidden description="Your ranks don't let you manage the images." />
    );
  }

  const total = data?.total ?? 0;
  const pageSize = data?.pageSize ?? 60;
  const offset = (page - 1) * pageSize;
  const filtering = debounced !== "" || scope !== "all";

  async function confirmArchive() {
    if (!archiving) return;
    try {
      await archive.mutateAsync(archiving.id);
      toast({
        title: "Image removed",
        variant: "success"
      });
      setArchiving(null);
    } catch (err) {
      toast({ title: "Couldn't remove the image", description: errorMessage(err), variant: "destructive" });
    }
  }

  return (
    <Stack gap="lg">
      <PageHeader title="Images" count={data && !filtering ? total : undefined} />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="uploads">Uploads</TabsTrigger>
          <TabsTrigger value="defaults">Built in</TabsTrigger>
        </TabsList>

        <TabsContent value="uploads">
          <Stack gap="md">
            {total > 0 || filtering ? (
              <div className="flex flex-wrap items-center gap-3">
                <Input
                  type="search"
                  value={searchInput}
                  placeholder="Sergeant insignia"
                  className="w-full sm:w-64"
                  aria-label="Search images"
                  onChange={(event) => setSearchInput(event.target.value)}
                />
                <Select
                  value={scope}
                  onValueChange={(value) => {
                    setScope(value);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-full sm:w-52" aria-label="Show">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All images</SelectItem>
                    {imageScopeCatalog.map((s) => (
                      <SelectItem key={s.key} value={s.key}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {/* `isPending`, not `isLoading`: a background refetch shouldn't
                replace the grid you're looking at with a spinner. */}
            {query.isPending ? (
              <LoadingState label="Loading images…" />
            ) : query.isError ? (
              <ErrorState
                title="Couldn't load the images"
                description={errorMessage(query.error)}
                onRetry={() => query.refetch()}
              />
            ) : !data || data.images.length === 0 ? (
              <EmptyState
                title={filtering ? "No images match" : "No images yet"}
                description={
                  filtering ? undefined : "Logos, insignia and photos show up here once someone uploads them."
                }
              />
            ) : (
              <>
                <Grid minColumnWidth="10rem" gap="sm">
                  {data.images.map((image) => (
                    <UploadCard
                      key={image.id}
                      image={image}
                      onRename={() => setEditing(image)}
                      onArchive={() => setArchiving(image)}
                    />
                  ))}
                </Grid>
                {total > pageSize ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-muted-foreground">
                      {offset + 1} to {offset + data.images.length} of {total}
                    </p>
                    <Pagination
                      page={page}
                      pageCount={Math.ceil(total / pageSize)}
                      onPageChange={setPage}
                    />
                  </div>
                ) : null}
              </>
            )}
          </Stack>
        </TabsContent>

        <TabsContent value="defaults">
          {query.isError ? (
            <ErrorState
              title="Couldn't load the built-in images"
              description={errorMessage(query.error)}
              onRetry={() => query.refetch()}
            />
          ) : (
            <DefaultsGrid defaults={data?.defaults ?? []} loading={query.isPending} />
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          {editing ? <EditImageForm image={editing} onClose={() => setEditing(null)} /> : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(archiving)} onOpenChange={(open) => !open && setArchiving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this image?</AlertDialogTitle>
            <AlertDialogDescription>
              Nobody can pick it any more. Where it's already used, it stays.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              destructive
              disabled={archive.isPending}
              onClick={(event) => {
                event.preventDefault();
                void confirmArchive();
              }}
            >
              {archive.isPending ? "Removing…" : "Remove image"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Stack>
  );
}

function UploadCard({
  image,
  onRename,
  onArchive
}: {
  image: MediaLibraryImage;
  onRename: () => void;
  onArchive: () => void;
}) {
  const use = scopeLabel.get(image.scope);
  const name = image.label ?? image.subjectLabel ?? use ?? "Image";
  return (
    <Card>
      <Thumbnail url={image.url} label={image.label} />
      <div className="flex items-start gap-1 py-3 pl-3 pr-1">
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 break-words text-sm font-semibold" title={name}>
            {name}
          </p>
          <p className="text-[13px] text-muted-foreground">
            {name === use ? null : <span className="block">{use}</span>}
            {image.uploadedBy ? <span className="block truncate">{image.uploadedBy.displayName}</span> : null}
            {formatDate(image.createdAt)}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton size="sm" variant="ghost" label={`Actions for ${name}`}>
              <MoreHorizontal aria-hidden />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onRename}>Edit</DropdownMenuItem>
            <DropdownMenuItem onSelect={onArchive} destructive>
              Remove
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </Card>
  );
}

function Thumbnail({ url, label }: { url: string; label: string | null }) {
  return (
    <div className="aspect-[4/3] bg-muted p-3">
      <img src={withImageSize(url, "md")} alt={label ?? ""} className="size-full object-contain" />
    </div>
  );
}

function DefaultsGrid({ defaults, loading }: { defaults: ScopedDefault[]; loading: boolean }) {
  if (loading) return <LoadingState label="Loading images…" />;
  if (defaults.length === 0) return <EmptyState title="No built-in images" />;
  return (
    <Grid minColumnWidth="10rem" gap="sm">
      {defaults.map((asset) => (
        <Card key={asset.id}>
          <Thumbnail url={asset.url} label={asset.label} />
          <p className="truncate px-4 py-3 text-sm font-semibold">{asset.label}</p>
        </Card>
      ))}
    </Grid>
  );
}

function EditImageForm({
  image,
  onClose
}: {
  image: MediaLibraryImage;
  onClose: () => void;
}) {
  const update = useUpdateScopedImage();
  const { toast } = useToast();
  const [label, setLabel] = useState(image.label ?? "");
  const [scope, setScope] = useState<ImageScope>(image.scope);

  // Re-scoping is only allowed within the same sensitivity class, matching the
  // backend rule (a character/record photo can never become a reusable brand image).
  const sensitive = scopeSensitive.get(image.scope) ?? false;
  const scopeOptions = imageScopeCatalog.filter((s) => s.sensitive === sensitive);

  async function save() {
    try {
      await update.mutateAsync({ imageId: image.id, label: label.trim() || null, scope });
      toast({ title: "Image saved", variant: "success" });
      onClose();
    } catch (err) {
      toast({ title: "Couldn't save the image", description: errorMessage(err), variant: "destructive" });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit image</DialogTitle>
      </DialogHeader>
      <Stack gap="md">
        <Field>
          <FieldLabel>Name</FieldLabel>
          <FieldControl>
            <Input
              value={label}
              placeholder="Sergeant insignia"
              onChange={(event) => setLabel(event.target.value)}
            />
          </FieldControl>
        </Field>
        <Field>
          <FieldLabel>Used for</FieldLabel>
          <Select value={scope} onValueChange={(value) => setScope(value as ImageScope)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {scopeOptions.map((s) => (
                <SelectItem key={s.key} value={s.key}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </Stack>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={save} loading={update.isPending}>
          Save changes
        </Button>
      </DialogFooter>
    </>
  );
}
