import { useRef, useState, type ChangeEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ImagePlus, Pin, PinOff, Send, Trash2 } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  Card,
  Checkbox,
  Combobox,
  DescriptionItem,
  DescriptionList,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  Input,
  Label,
  LoadingState,
  ErrorState,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Stack,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast
} from "@open8/ui";
import type { AnnouncementStatus, AnnouncementVisibility } from "@open8/types";

import { api, type AnnouncementAudienceOptions, type AnnouncementDetail } from "../../lib/api";
import {
  useAnnouncement,
  useAnnouncementAudienceOptions,
  useDeleteAnnouncement,
  useUpdateAnnouncement
} from "../../lib/announcements";
import { errorMessage, isForbidden } from "@open8/api-client";
import { AudienceBadge } from "../../components/audience-badge";
import { Markdown } from "../../components/markdown";
import { formatDate, formatDateTime } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";
import {
  announcementStatusBadge,
  announcementStatusLabel,
  announcementVisibilityHint,
  announcementVisibilityLabel
} from "./announcement-meta";

export function AnnouncementDetailPage() {
  const { announcementRef = "" } = useParams<{ announcementRef: string }>();
  const query = useAnnouncement(announcementRef);
  usePageTitle(query.data?.title);
  const audience = useAnnouncementAudienceOptions({
    enabled: Boolean(query.data?.canManage)
  });

  return (
    <Stack gap="lg">
      {query.data ? (
        <PageHeader
          breadcrumb={
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbLink asChild>
                    <Link to="/announcements">Announcements</Link>
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage>{query.data.title}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          }
          title={query.data.title}
          description={query.data.summary ?? undefined}
          actions={
            <HeaderActions
              announcementRef={announcementRef}
              announcement={query.data}
              audience={audience.data}
            />
          }
        />
      ) : null}

      {query.isPending ? (
        <LoadingState label="Loading announcement…" />
      ) : query.isError ? (
        isForbidden(query.error) ? (
          <Forbidden description="You don't have access to this announcement." />
        ) : (
          <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
        )
      ) : (
        <AnnouncementTabs
          announcementRef={announcementRef}
          announcement={query.data}
          audience={audience.data}
        />
      )}
    </Stack>
  );
}

function HeaderActions({
  announcementRef,
  announcement,
  audience
}: {
  announcementRef: string;
  announcement: AnnouncementDetail;
  audience: AnnouncementAudienceOptions | undefined;
}) {
  const { toast } = useToast();
  const update = useUpdateAnnouncement(announcementRef);

  function publish() {
    update.mutate(
      { status: "published" },
      {
        onSuccess: () => toast({ title: "Announcement published", variant: "success" }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  function togglePin() {
    update.mutate(
      { pinned: !announcement.pinned },
      {
        onSuccess: () =>
          toast({ title: announcement.pinned ? "Unpinned" : "Pinned", variant: "success" }),
        onError: (error) => toast({ title: errorMessage(error), variant: "destructive" })
      }
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <AudienceBadge
        target={announcement}
        options={audience}
        fallbackLabel={announcementVisibilityLabel[announcement.visibility]}
      />
      {announcement.canManage ? (
        <Badge variant={announcementStatusBadge[announcement.status]}>
          {announcementStatusLabel[announcement.status]}
        </Badge>
      ) : null}
      {announcement.canManage ? (
        <>
          <Button variant="outline" size="sm" onClick={togglePin} loading={update.isPending}>
            {announcement.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
            {announcement.pinned ? "Unpin" : "Pin"}
          </Button>
          {announcement.status === "draft" ? (
            <Button size="sm" onClick={publish} loading={update.isPending}>
              <Send aria-hidden />
              Publish
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function AnnouncementTabs({
  announcementRef,
  announcement,
  audience
}: {
  announcementRef: string;
  announcement: AnnouncementDetail;
  audience: AnnouncementAudienceOptions | undefined;
}) {
  const canManage = announcement.canManage;
  // A freshly created announcement is empty — drop managers straight into the editor.
  const defaultTab = canManage && !announcement.body.trim() ? "edit" : "content";
  return (
    <Tabs defaultValue={defaultTab}>
      <TabsList>
        <TabsTrigger value="content">Announcement</TabsTrigger>
        {canManage ? <TabsTrigger value="edit">Edit</TabsTrigger> : null}
        {canManage ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
      </TabsList>

      <TabsContent value="content">
        <ContentTab announcement={announcement} audience={audience} />
      </TabsContent>

      {/* `forceMount`: both editing tabs hold an unsaved draft in local state, and
          Radix unmounts inactive tab content. */}
      {canManage ? (
        <TabsContent value="edit" forceMount className="data-[state=inactive]:hidden">
          <EditTab announcementRef={announcementRef} announcement={announcement} />
        </TabsContent>
      ) : null}

      {canManage ? (
        <TabsContent value="settings" forceMount className="data-[state=inactive]:hidden">
          <SettingsTab
            announcementRef={announcementRef}
            announcement={announcement}
          />
        </TabsContent>
      ) : null}
    </Tabs>
  );
}

function ContentTab({
  announcement,
  audience
}: {
  announcement: AnnouncementDetail;
  audience: AnnouncementAudienceOptions | undefined;
}) {
  return (
    <Stack gap="md">
      <Card className="p-6">
        {announcement.body.trim() ? (
          <Markdown>{announcement.body}</Markdown>
        ) : (
          <p className="text-sm text-muted-foreground">This announcement has no content yet.</p>
        )}
      </Card>

      <Card className="p-5">
        <DescriptionList columns={2}>
          <DescriptionItem term="Audience">
            <AudienceBadge
              target={announcement}
              options={audience}
              fallbackLabel={announcementVisibilityLabel[announcement.visibility]}
            />
            {announcement.canManage ? (
              <span className="mt-1 block text-xs text-muted-foreground">
                {announcementVisibilityHint[announcement.visibility]}
              </span>
            ) : null}
          </DescriptionItem>
          <DescriptionItem term="Published">
            {announcement.publishedAt ? formatDateTime(announcement.publishedAt) : "Not published yet"}
          </DescriptionItem>
          <DescriptionItem term="Last updated">
            {formatDateTime(announcement.updatedAt)}
            {announcement.updatedBy ? (
              <span className="block text-xs text-muted-foreground">by {announcement.updatedBy.displayName}</span>
            ) : null}
          </DescriptionItem>
          <DescriptionItem term="Created">
            {formatDate(announcement.createdAt)}
            {announcement.createdBy ? (
              <span className="block text-xs text-muted-foreground">by {announcement.createdBy.displayName}</span>
            ) : null}
          </DescriptionItem>
        </DescriptionList>
      </Card>
    </Stack>
  );
}

function EditTab({
  announcementRef,
  announcement
}: {
  announcementRef: string;
  announcement: AnnouncementDetail;
}) {
  const { toast } = useToast();
  const update = useUpdateAnnouncement(announcementRef);

  const { draft, edit, dirty } = useDraft({
    title: announcement.title,
    summary: announcement.summary ?? "",
    body: announcement.body
  });
  useUnsavedChanges(dirty);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const next = { ...draft, title: draft.title.trim(), summary: draft.summary.trim() };
    if (next.title.length < 2) return;
    edit(next);
    update.mutate(
      { ...next, summary: next.summary || null },
      { onSuccess: () => toast({ title: "Announcement saved", variant: "success" }) }
    );
  }

  return (
    <form onSubmit={handleSave}>
      <Stack gap="md">
        {update.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save announcement</AlertTitle>
            <AlertDescription>{errorMessage(update.error)}</AlertDescription>
          </Alert>
        ) : null}

        <Field required>
          <FieldLabel>Title</FieldLabel>
          <FieldControl>
            <Input 
              value={draft.title}
              onChange={(event) => edit({ title: event.target.value })}
              maxLength={200}
              required
            />
          </FieldControl>
        </Field>

        <Field>
          <FieldLabel>Summary</FieldLabel>
          <FieldControl>
            <Textarea
              value={draft.summary}
              onChange={(event) => edit({ summary: event.target.value })}
              rows={2}
              maxLength={2000}
            />
          </FieldControl>
        </Field>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="announcement-body">Body</Label>
            <InsertImageButton
              onInsert={(markdown) => edit({ body: insertAtCursor(bodyRef.current, markdown) })}
            />
          </div>
          <p className="text-xs text-muted-foreground">Supports markdown.</p>
          <div className="grid gap-4 lg:grid-cols-2">
            <Textarea
              id="announcement-body"
              ref={bodyRef}
              value={draft.body}
              onChange={(event) => edit({ body: event.target.value })}
              rows={16}
              maxLength={100000}
              className="font-mono text-xs"
              placeholder={"## Server maintenance\n\nThe server will be down Saturday from 2–4pm ET…"}
            />
            <Card className="max-h-[28rem] overflow-auto p-4">
              {draft.body.trim() ? (
                <Markdown>{draft.body}</Markdown>
              ) : (
                <p className="text-sm text-muted-foreground">Preview shows up here as you type.</p>
              )}
            </Card>
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit" loading={update.isPending} disabled={!dirty}>
            Save changes
          </Button>
        </div>
      </Stack>
    </form>
  );
}

function SettingsTab({
  announcementRef,
  announcement
}: {
  announcementRef: string;
  announcement: AnnouncementDetail;
}) {
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const navigate = useNavigate();
  const update = useUpdateAnnouncement(announcementRef);
  const remove = useDeleteAnnouncement(announcementRef);
  const options = useAnnouncementAudienceOptions();

  const { draft, edit, dirty } = useDraft({
    status: announcement.status,
    pinned: announcement.pinned,
    visibility: announcement.visibility,
    departmentId: announcement.departmentId ?? "",
    visibleRankIds: announcement.visibleRankIds
  });
  useUnsavedChanges(dirty);
  const { visibility, departmentId, visibleRankIds: rankIds } = draft;
  const [error, setError] = useState<string | undefined>(undefined);

  function toggleRank(id: string, checked: boolean) {
    edit({ visibleRankIds: checked ? [...rankIds, id] : rankIds.filter((rankId) => rankId !== id) });
  }

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (visibility === "department" && !departmentId) {
      setError("Choose the department that can read this.");
      return;
    }
    if (visibility === "rank" && rankIds.length === 0) {
      setError("Choose at least one rank that can read this.");
      return;
    }
    setError(undefined);

    const next = {
      ...draft,
      departmentId: visibility === "department" ? departmentId : "",
      visibleRankIds: visibility === "rank" ? rankIds : []
    };
    edit(next);
    update.mutate(
      { ...next, departmentId: next.departmentId || null },
      { onSuccess: () => toast({ title: "Settings saved", variant: "success" }) }
    );
  }

  async function handleDelete() {
    await remove.mutateAsync(undefined);
    toast({ title: `Deleted ${announcement.title}`, variant: "success" });
    navigate("/announcements", alreadySaved);
  }

  return (
    <Stack gap="lg">
      <Card>
        <form onSubmit={handleSave} className="p-5">
          <Stack gap="md">
            {update.isError ? (
              <Alert variant="destructive">
                <AlertTitle>Couldn't save settings</AlertTitle>
                <AlertDescription>{errorMessage(update.error)}</AlertDescription>
              </Alert>
            ) : null}

            <Field>
              <FieldLabel>Status</FieldLabel>
              <Select
                value={draft.status}
                onValueChange={(value) => edit({ status: value as AnnouncementStatus })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">Draft — visible only to staff</SelectItem>
                  <SelectItem value="published">Published — visible to its audience</SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription>Drafts stay hidden from members until you publish.</FieldDescription>
            </Field>

            <label className="flex items-center justify-between gap-4 rounded-md border border-border px-4 py-3">
              <span>
                <span className="block text-sm font-medium text-foreground">Pin to top</span>
                <span className="block text-xs text-muted-foreground">
                  Pinned announcements float to the top of the feed.
                </span>
              </span>
              <Switch checked={draft.pinned} onCheckedChange={(pinned) => edit({ pinned })} aria-label="Pin to top" />
            </label>

            <Field>
              <FieldLabel>Who can read this</FieldLabel>
              <Select
                value={visibility}
                onValueChange={(value) => {
                  edit({ visibility: value as AnnouncementVisibility });
                  setError(undefined);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="members">{announcementVisibilityLabel.members}</SelectItem>
                  <SelectItem value="department">{announcementVisibilityLabel.department}</SelectItem>
                  <SelectItem value="rank">{announcementVisibilityLabel.rank}</SelectItem>
                  <SelectItem value="staff">{announcementVisibilityLabel.staff}</SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription>{announcementVisibilityHint[visibility]}</FieldDescription>
            </Field>

            {visibility === "department" ? (
              <Field required error={error && !departmentId ? error : undefined}>
                <FieldLabel>Department</FieldLabel>
                <Combobox
                  options={(options.data?.departments ?? []).map((department) => ({
                    value: department.id,
                    label: department.name,
                    iconUrl: department.iconUrl
                  }))}
                  value={departmentId}
                  onChange={(value) => {
                    edit({ departmentId: value });
                    setError(undefined);
                  }}
                  placeholder={options.isPending ? "Loading departments…" : "Choose a department"}
                  searchPlaceholder="Search departments"
                  emptyText="No departments"
                  disabled={options.isPending}
                  aria-label="Select a department"
                />
              </Field>
            ) : null}

            {visibility === "rank" ? (
              <Field error={error && rankIds.length === 0 ? error : undefined}>
                <FieldLabel>Ranks</FieldLabel>
                <RankChecklist
                  ranks={options.data?.ranks ?? []}
                  loading={options.isPending}
                  selected={rankIds}
                  onToggle={toggleRank}
                />
              </Field>
            ) : null}

            <div className="flex justify-end">
              <Button type="submit" loading={update.isPending} disabled={!dirty}>
                Save settings
              </Button>
            </div>
          </Stack>
        </form>
      </Card>

      <Card className="border-destructive/40">
        <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">Delete this announcement</p>
            <p className="text-sm text-muted-foreground">
              The announcement is removed from the feed. This can't be undone.
            </p>
          </div>
          <Button
            variant="destructive"
            className="sm:shrink-0"
            onClick={() =>
              confirm({
                title: `Delete ${announcement.title}?`,
                description: "This removes the announcement from your community's feed.",
                confirmLabel: "Delete announcement",
                destructive: true,
                onConfirm: handleDelete
              })
            }
          >
            <Trash2 aria-hidden />
            Delete announcement
          </Button>
        </div>
      </Card>

      {dialog}
    </Stack>
  );
}

function RankChecklist({
  ranks,
  loading,
  selected,
  onToggle
}: {
  ranks: { id: string; name: string; departmentName: string | null }[];
  loading: boolean;
  selected: string[];
  onToggle: (id: string, checked: boolean) => void;
}) {
  if (loading) {
    return <LoadingState label="Loading ranks…" />;
  }
  if (ranks.length === 0) {
    return (
      <p className="rounded-md border border-border px-4 py-3 text-sm text-muted-foreground">
        No ranks yet — add some first, or pick a different audience.
      </p>
    );
  }

  return (
    <div className="divide-y divide-border rounded-md border border-border">
      {ranks.map((rank) => (
        <label
          key={rank.id}
          className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-muted/40"
        >
          <Checkbox
            checked={selected.includes(rank.id)}
            onCheckedChange={(checked) => onToggle(rank.id, checked === true)}
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium text-foreground">{rank.name}</span>
            <span className="block text-xs text-muted-foreground">
              {rank.departmentName ?? "Community-wide rank"}
            </span>
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * Drop `markdown` in at the caret, or at the end when the textarea isn't focused.
 * Surrounding blank lines keep an image its own block: markdown glues an image to
 * the paragraph above it otherwise.
 */
function insertAtCursor(textarea: HTMLTextAreaElement | null, markdown: string): string {
  const block = `\n\n${markdown}\n\n`;
  if (!textarea) return block;
  // Read from the page: more may have been typed while the picture uploaded.
  const current = textarea.value;
  const start = textarea.selectionStart ?? current.length;
  const end = textarea.selectionEnd ?? start;
  return `${current.slice(0, start)}${block}${current.slice(end)}`;
}

/** Upload a picture and hand back the markdown for it. Errors surface as a toast. */
function InsertImageButton({ onInsert }: { onInsert: (markdown: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const url = await api.uploadImage(file);
      onInsert(`![](${url})`);
    } catch (error) {
      toast({ title: errorMessage(error), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={handleFile}
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        loading={busy}
        onClick={() => inputRef.current?.click()}
      >
        <ImagePlus aria-hidden />
        Insert image
      </Button>
    </>
  );
}
