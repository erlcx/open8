import { useRef, useState, type ChangeEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Badge,
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Forbidden,
  Input,
  LoadingState,
  ErrorState,
  PageHeader,
  SaveBar,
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
  useToast
} from "@open8/ui";
import type { AnnouncementStatus } from "@open8/types";

import { api, type AnnouncementAudienceOptions, type AnnouncementDetail } from "../../lib/api";
import {
  useAnnouncement,
  useAnnouncementAudienceOptions,
  useDeleteAnnouncement,
  useUpdateAnnouncement
} from "../../lib/announcements";
import { errorMessage, isForbidden } from "@open8/api-client";
import { Audience, AudienceFields, audienceOnly, audienceProblem } from "../../components/audience";
import { BackLink } from "../../components/back-link";
import { DeleteSection } from "../../components/delete-section";
import { Markdown, withoutTitle } from "../../components/markdown";
import { MarkdownEditor } from "../../components/markdown-editor";
import { formatDateTime } from "../../lib/format";
import { useConfirm } from "../../lib/use-confirm";
import { useDraft } from "../../lib/use-draft";
import { usePageTitle } from "../../lib/use-page-title";
import { alreadySaved, useUnsavedChanges } from "../../lib/use-unsaved-changes";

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
          breadcrumb={<BackLink to="/announcements">Announcements</BackLink>}
          title={query.data.title}
          description={query.data.summary}
          actions={
            query.data.canManage ? (
              <HeaderActions
                announcementRef={announcementRef}
                announcement={query.data}
                audience={audience.data}
              />
            ) : null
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
        <AnnouncementTabs announcementRef={announcementRef} announcement={query.data} />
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
    <>
      {announcement.status === "draft" ? <Badge variant="neutral">Draft</Badge> : null}
      <span className="text-sm text-muted-foreground">
        <Audience target={announcement} options={audience} />
      </span>
      <Button variant="outline" onClick={togglePin} disabled={update.isPending}>
        {announcement.pinned ? "Unpin" : "Pin"}
      </Button>
      {announcement.status === "draft" ? (
        <Button onClick={publish} loading={update.isPending}>
          Publish
        </Button>
      ) : null}
    </>
  );
}

function AnnouncementTabs({
  announcementRef,
  announcement
}: {
  announcementRef: string;
  announcement: AnnouncementDetail;
}) {
  const canManage = announcement.canManage;
  // A new announcement has nothing to read yet, so whoever made it starts by writing.
  const defaultTab = canManage && !announcement.body.trim() ? "edit" : "content";
  return (
    <Tabs defaultValue={defaultTab}>
      <TabsList>
        <TabsTrigger value="content">Announcement</TabsTrigger>
        {canManage ? <TabsTrigger value="edit">Edit</TabsTrigger> : null}
        {canManage ? <TabsTrigger value="settings">Settings</TabsTrigger> : null}
      </TabsList>

      <TabsContent value="content">
        <ContentTab announcement={announcement} />
      </TabsContent>

      {/* `forceMount` keeps unsaved text while another tab is open. Radix then leaves hiding it to us. */}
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

/** The text itself, on something like a page. */
function ContentTab({ announcement }: { announcement: AnnouncementDetail }) {
  const text = withoutTitle(announcement.body, announcement.title).trim();
  return (
    <Card className="max-w-3xl px-5 py-6 sm:px-10 sm:py-9">
      {text ? <Markdown>{text}</Markdown> : <p className="text-muted-foreground">Nothing written yet.</p>}
      <p className="mt-8 text-[13px] text-muted-foreground">
        {announcement.publishedAt ? formatDateTime(announcement.publishedAt) : "Not published yet"}
        {announcement.createdBy ? `, by ${announcement.createdBy.displayName}` : null}
      </p>
    </Card>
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

  const { draft, edit, discard, dirty } = useDraft({
    title: announcement.title,
    summary: announcement.summary ?? "",
    body: announcement.body
  });
  useUnsavedChanges(dirty);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const next = { ...draft, title: draft.title.trim(), summary: draft.summary.trim() };
    edit(next);
    update.mutate(
      { ...next, summary: next.summary || null },
      { onSuccess: () => toast({ title: "Announcement saved", variant: "success" }) }
    );
  }

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-4">
      {update.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't save the announcement</AlertTitle>
          <AlertDescription>{errorMessage(update.error)}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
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
            <Input
              value={draft.summary}
              onChange={(event) => edit({ summary: event.target.value })}
              maxLength={2000}
            />
          </FieldControl>
        </Field>
      </div>

      <MarkdownEditor
        inputRef={bodyRef}
        value={draft.body}
        onChange={(body) => edit({ body })}
        placeholder="The server will be down Saturday from 2 to 4 pm ET."
        actions={
          <InsertImageButton
            onInsert={(markdown) => edit({ body: insertAtCursor(bodyRef.current, markdown) })}
          />
        }
      />

      <SaveBar
        dirty={dirty}
        saving={update.isPending}
        onDiscard={discard}
        problem={draft.title.trim().length < 2 ? "Enter a title" : null}
      />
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
  const navigate = useNavigate();
  const update = useUpdateAnnouncement(announcementRef);
  const remove = useDeleteAnnouncement(announcementRef);
  const options = useAnnouncementAudienceOptions();

  const { draft, edit, discard, dirty } = useDraft({
    status: announcement.status,
    pinned: announcement.pinned,
    visibility: announcement.visibility,
    departmentId: announcement.departmentId ?? "",
    visibleRankIds: announcement.visibleRankIds
  });
  useUnsavedChanges(dirty);
  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const next = audienceOnly(draft);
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
    <Stack gap="lg" className="max-w-2xl">
      <form onSubmit={handleSave} className="flex flex-col gap-4">
        {update.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn't save the settings</AlertTitle>
            <AlertDescription>{errorMessage(update.error)}</AlertDescription>
          </Alert>
        ) : null}
        <Card className="flex flex-col gap-4 p-5">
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
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="published">Published</SelectItem>
              </SelectContent>
            </Select>
            {draft.status === "draft" ? (
              <FieldDescription>Only staff see a draft.</FieldDescription>
            ) : null}
          </Field>
          <label className="flex cursor-pointer items-center justify-between gap-4 text-sm font-medium">
            Keep it at the top of the list
            <Switch checked={draft.pinned} onCheckedChange={(pinned) => edit({ pinned })} />
          </label>
          <AudienceFields
            draft={draft}
            edit={edit}
            options={options.data}
            error={options.error}
            noun="announcements"
          />
        </Card>
        <SaveBar
          dirty={dirty}
          saving={update.isPending}
          onDiscard={discard}
          problem={audienceProblem(draft)}
        />
      </form>

      <DeleteSection
        name={announcement.title}
        noun="announcement"
        consequence="It disappears from the list, for good."
        onDelete={handleDelete}
      />
    </Stack>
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
        Insert image
      </Button>
    </>
  );
}
