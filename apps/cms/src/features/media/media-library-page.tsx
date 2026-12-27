import { useEffect, useMemo, useState } from "react";
import { Images, MoreHorizontal } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
  withImageSize
} from "@openten8/ui";
import { imageScopeCatalog, type ImageScope } from "@openten8/types";

import type { MediaLibraryImage, ScopedDefault } from "../../lib/api";
import { errorMessage } from "@openten8/api-client";
import { useArchiveScopedImage, useMediaLibrary, useUpdateScopedImage } from "../../lib/media";
import { formatDate } from "../../lib/format";
import { usePageParam, useSearchParamState } from "../../lib/use-search-param";
import { useCommunityContext } from "../communities/community-layout";

const scopeLabel = new Map<ImageScope, string>(imageScopeCatalog.map((s) => [s.key, s.label]));
const scopeSensitive = new Map<ImageScope, boolean>(imageScopeCatalog.map((s) => [s.key, s.sensitive]));

export function MediaLibraryPage() {
  const { community, viewer } = useCommunityContext();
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
    const id = setTimeout(() => {
      setDebounced(searchInput.trim());
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(id);
  }, [searchInput, setSearch, setPage]);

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
      <Forbidden
        title="Media library is restricted"
        description="You need the Manage media library permission to browse this community's images."
      />
    );
  }

  const total = data?.total ?? 0;
  const pageSize = data?.pageSize ?? 60;
  const offset = (page - 1) * pageSize;
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(total, offset + (data?.images.length ?? 0));
  const filtering = debounced !== "" || scope !== "all";

  async function confirmArchive() {
    if (!archiving) return;
    try {
      await archive.mutateAsync(archiving.id);
      toast({
        title: "Image archived",
        description: "It no longer appears in pickers.",
        variant: "success"
      });
      setArchiving(null);
    } catch (err) {
      toast({ title: "Couldn't archive image", description: errorMessage(err), variant: "destructive" });
    }
  }

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={community.name}
        title="Media library"
        description="Every image uploaded to this community. Character and record photos are shown by context and are never offered in reusable field pickers."
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="uploads">Uploads</TabsTrigger>
          <TabsTrigger value="defaults">Platform defaults</TabsTrigger>
        </TabsList>

        <TabsContent value="uploads" className="pt-4">
          <Stack gap="md">
            <div className="flex flex-wrap items-end gap-3">
              <Field className="w-56">
                <FieldLabel>Scope</FieldLabel>
                <Select
                  value={scope}
                  onValueChange={(value) => {
                    setScope(value);
                    setPage(1);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All scopes</SelectItem>
                    {imageScopeCatalog.map((s) => (
                      <SelectItem key={s.key} value={s.key}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field className="w-64">
                <FieldLabel>Search labels</FieldLabel>
                <Input
                  value={searchInput}
                  placeholder="Sergeant insignia"
                  aria-label="Search image labels"
                  onChange={(event) => setSearchInput(event.target.value)}
                />
              </Field>
            </div>

            {/* `isPending`, not `isLoading`: a background refetch shouldn't
                replace the grid you're looking at with a spinner. */}
            {query.isPending ? (
              <LoadingState label="Loading images…" />
            ) : query.isError ? (
              <ErrorState
                title="Couldn't load the media library"
                description={errorMessage(query.error)}
                onRetry={() => query.refetch()}
              />
            ) : !data || data.images.length === 0 ? (
              <EmptyState
                icon={<Images aria-hidden />}
                title={filtering ? "No images match your filters" : "No images yet"}
                description={
                  filtering
                    ? "Try a different scope, or a different label."
                    : "Images uploaded across the community's branding, departments, ranks, civilians, and records will appear here."
                }
              />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {data.images.map((image) => (
                    <UploadCard
                      key={image.id}
                      image={image}
                      onRename={() => setEditing(image)}
                      onArchive={() => setArchiving(image)}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground">
                    Showing {from}–{to} of {total}
                  </p>
                  <Pagination
                    page={page}
                    pageCount={Math.max(1, Math.ceil(total / pageSize))}
                    onPageChange={setPage}
                  />
                </div>
              </>
            )}
          </Stack>
        </TabsContent>

        <TabsContent value="defaults" className="pt-4">
          <DefaultsGrid defaults={data?.defaults ?? []} loading={query.isPending} />
        </TabsContent>
      </Tabs>

      <EditImageDialog image={editing} onClose={() => setEditing(null)} />

      <AlertDialog open={Boolean(archiving)} onOpenChange={(open) => !open && setArchiving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive this image?</AlertDialogTitle>
            <AlertDialogDescription>
              It will stop appearing in pickers and the library. Anywhere it's already set keeps working.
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
              {archive.isPending ? "Archiving…" : "Archive"}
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
  return (
    <Card className="overflow-hidden">
      <div className="aspect-video w-full bg-muted">
        <img src={withImageSize(image.url, "md")} alt={image.label ?? ""} className="size-full object-contain" />
      </div>
      <div className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <p className="line-clamp-1 text-sm font-medium">{image.label ?? "Untitled image"}</p>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton size="sm" variant="ghost" label="Image actions">
                <MoreHorizontal aria-hidden />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onRename}>Rename / re-scope</DropdownMenuItem>
              <DropdownMenuItem onSelect={onArchive} className="text-destructive">
                Archive
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="neutral">{scopeLabel.get(image.scope) ?? image.scope}</Badge>
          {image.sensitive ? <Badge variant="warning">Sensitive</Badge> : null}
        </div>
        <p className="text-xs text-muted-foreground">
          {image.subjectLabel ? <span>{image.subjectLabel} · </span> : null}
          {image.uploadedBy?.displayName ? <span>by {image.uploadedBy.displayName} · </span> : null}
          {formatDate(image.createdAt)}
        </p>
      </div>
    </Card>
  );
}

function DefaultsGrid({ defaults, loading }: { defaults: ScopedDefault[]; loading: boolean }) {
  if (loading) return <LoadingState label="Loading defaults…" />;
  if (defaults.length === 0) {
    return (
      <EmptyState
        icon={<Images aria-hidden />}
        title="No platform defaults"
        description="Default rank insignia, department icons, and maps appear here once the platform ships them."
      />
    );
  }
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {defaults.map((asset) => (
        <Card key={asset.id} className="overflow-hidden">
          <div className="aspect-video w-full bg-muted">
            <img src={withImageSize(asset.url, "md")} alt={asset.label} className="size-full object-contain" />
          </div>
          <div className="flex items-center justify-between gap-2 p-3">
            <p className="line-clamp-1 text-sm font-medium">{asset.label}</p>
            <Badge variant="neutral">Default</Badge>
          </div>
        </Card>
      ))}
    </div>
  );
}

function EditImageDialog({
  image,
  onClose
}: {
  image: MediaLibraryImage | null;
  onClose: () => void;
}) {
  const update = useUpdateScopedImage();
  const { toast } = useToast();
  const [label, setLabel] = useState("");
  const [scope, setScope] = useState<ImageScope | null>(null);

  // Re-scoping is only allowed within the same sensitivity class, matching the
  // backend rule (a character/record photo can never become a reusable brand image).
  const scopeOptions = useMemo(() => {
    if (!image) return [];
    const sensitive = scopeSensitive.get(image.scope) ?? false;
    return imageScopeCatalog.filter((s) => s.sensitive === sensitive);
  }, [image]);

  // Sync local state when a new image opens.
  useEffect(() => {
    if (image) {
      setLabel(image.label ?? "");
      setScope(image.scope);
    }
  }, [image]);

  async function save() {
    if (!image || !scope) return;
    try {
      await update.mutateAsync({ imageId: image.id, label: label.trim() || null, scope });
      toast({ title: "Image updated", variant: "success" });
      onClose();
    } catch (err) {
      toast({ title: "Couldn't update image", description: errorMessage(err), variant: "destructive" });
    }
  }

  return (
    <Dialog open={Boolean(image)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit image</DialogTitle>
        </DialogHeader>
        <Stack gap="md">
          <Field>
            <FieldLabel>Label</FieldLabel>
            <Input
              value={label}
              placeholder="Sergeant insignia"
              onChange={(event) => setLabel(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel>Scope</FieldLabel>
            <Select value={scope ?? undefined} onValueChange={(value) => setScope(value as ImageScope)}>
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
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={update.isPending}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
