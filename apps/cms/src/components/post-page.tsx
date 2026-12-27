import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  IconButton,
  Input,
  PageHeader,
  SaveBar,
  Stack,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast
} from "@open8/ui";
import type { DocumentStatus } from "@open8/types";
import { ApiError, errorMessage } from "@open8/api-client";

import type { DocumentAudienceOptions, UpdateDocumentInput } from "../lib/api";
import { useConfirm } from "../lib/use-confirm";
import { useDraft } from "../lib/use-draft";
import { useSearchParamState } from "../lib/use-search-param";
import { alreadySaved, useUnsavedChanges } from "../lib/use-unsaved-changes";
import { useCommunityContext } from "../features/communities/community-layout";
import { Audience, AudienceFields, audienceOnly, audienceProblem, type AudienceTarget } from "./audience";
import { BackLink } from "./back-link";
import { Markdown, withoutTitle } from "./markdown";
import { MarkdownEditor } from "./markdown-editor";

/** A document or an announcement: a text that staff write, publish and choose readers for. */
interface Post extends AudienceTarget {
  id: string;
  title: string;
  summary: string | null;
  body: string;
  status: DocumentStatus;
  canManage: boolean;
}

interface PostPageProps {
  post: Post;
  noun: "document" | "announcement";
  /** The page that lists them, and what it's called. */
  listPath: string;
  listLabel: string;
  update: UseMutationResult<unknown, Error, UpdateDocumentInput>;
  remove: UseMutationResult<unknown, Error, void>;
  audienceOptions: UseQueryResult<DocumentAudienceOptions>;
  /** When it was written and by whom, under the text. */
  byline: ReactNode;
  /** An example of the text. */
  placeholder: string;
  /** What the summary is for. */
  summaryHint: string;
  /** What goes with it when it's deleted. */
  deleteConsequence: string;
  /** More for the menu, above the usual. */
  menuItems?: ReactNode;
  history?: ReactNode;
}

export function PostPage(props: PostPageProps) {
  const { post, listPath, listLabel, byline } = props;
  if (post.canManage) return <ManagedPost {...props} />;
  return (
    <Stack gap="lg">
      <PageHeader breadcrumb={<BackLink to={listPath}>{listLabel}</BackLink>} title={post.title} />
      <Reading post={post} byline={byline} />
    </Stack>
  );
}

/** Instead of the page, when it can't be shown. */
export function PostError({
  query,
  noun,
  listPath,
  listLabel
}: Pick<PostPageProps, "noun" | "listPath" | "listLabel"> & { query: UseQueryResult<unknown> }) {
  const missing = query.error instanceof ApiError && query.error.status === 404;
  return (
    <Stack gap="lg">
      <BackLink to={listPath}>{listLabel}</BackLink>
      {missing ? (
        <EmptyState
          title={`You can't read this ${noun}`}
          description="It was deleted, or it's only for some ranks or departments."
        />
      ) : (
        <ErrorState description={errorMessage(query.error)} onRetry={() => query.refetch()} />
      )}
    </Stack>
  );
}

/** The text on a page of its own, in lines of a comfortable length. */
function Reading({ post, byline }: Pick<PostPageProps, "post" | "byline">) {
  const text = withoutTitle(post.body, post.title).trim();
  return (
    <Card className="max-w-3xl px-5 py-6 text-base sm:px-10 sm:py-9">
      <div className="max-w-[52ch]">
        {text ? <Markdown>{text}</Markdown> : <p className="text-muted-foreground">Nothing written yet.</p>}
        <p className="mt-8 text-[13px] text-muted-foreground">{byline}</p>
      </div>
    </Card>
  );
}

function ManagedPost({
  post,
  noun,
  listPath,
  listLabel,
  update,
  remove,
  audienceOptions,
  byline,
  placeholder,
  summaryHint,
  deleteConsequence,
  menuItems,
  history
}: PostPageProps) {
  const { viewer } = useCommunityContext();
  const { toast } = useToast();
  const { confirm, dialog } = useConfirm();
  const navigate = useNavigate();
  const [tab, setTab] = useSearchParamState("tab", "read", { replace: true });

  // One draft for every tab, so publishing never leaves out something that was just written.
  const saved = {
    title: post.title,
    summary: post.summary ?? "",
    body: post.body,
    visibility: post.visibility,
    departmentId: post.departmentId ?? "",
    visibleRankIds: post.visibleRankIds
  };
  const { draft, edit, discard, dirty } = useDraft(saved);
  useUnsavedChanges(dirty);
  const isDraft = post.status === "draft";
  const problem = draft.title.trim().length < 2 ? "Enter a title" : audienceProblem(draft);

  function save(status?: DocumentStatus) {
    const next = audienceOnly({ ...draft, title: draft.title.trim(), summary: draft.summary.trim() });
    edit(next);
    const changed = (...keys: (keyof typeof saved)[]) =>
      keys.some((key) => JSON.stringify(next[key]) !== JSON.stringify(saved[key]));
    update.mutate(
      {
        ...(changed("title") && { title: next.title }),
        ...(changed("summary") && { summary: next.summary || null }),
        ...(changed("body") && { body: next.body }),
        ...(changed("visibility", "departmentId", "visibleRankIds") && {
          visibility: next.visibility,
          departmentId: next.departmentId || null,
          visibleRankIds: next.visibleRankIds
        }),
        ...(status && { status })
      },
      {
        onSuccess: () => {
          if (status === "published") setTab("read");
          const done = { published: "Published", draft: "Unpublished. Only staff can see it now" };
          toast({ title: status ? done[status] : "Saved", variant: "success" });
        },
        onError: (error) =>
          toast({
            title: status ? "Couldn't change it" : "Couldn't save it",
            description: errorMessage(error),
            variant: "destructive"
          })
      }
    );
  }

  function publish() {
    if (!draft.body.trim()) {
      setTab("edit");
      toast({ title: `Write the ${noun} first`, variant: "destructive" });
    } else if (problem) {
      setTab(draft.title.trim().length < 2 ? "edit" : "readers");
      toast({ title: problem, variant: "destructive" });
    } else {
      save("published");
    }
  }

  const askToDelete = () =>
    confirm({
      title: `Delete ${post.title}?`,
      description: deleteConsequence,
      confirmLabel: `Delete ${noun}`,
      destructive: true,
      onConfirm: async () => {
        await remove.mutateAsync();
        toast({ title: `Deleted ${post.title}`, variant: "success" });
        navigate(listPath, alreadySaved);
      }
    });

  return (
    <Stack gap="lg">
      <PageHeader
        breadcrumb={<BackLink to={listPath}>{listLabel}</BackLink>}
        title={
          <>
            {post.title}
            {isDraft ? <Badge className="ml-3 align-middle font-sans">Draft</Badge> : null}
          </>
        }
        actions={
          <>
            {isDraft ? (
              <Button onClick={publish} loading={update.isPending}>
                Publish
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton variant="outline" label={`More for ${post.title}`}>
                  <MoreHorizontal aria-hidden />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {menuItems}
                {isDraft ? null : (
                  <DropdownMenuItem onSelect={() => save("draft")} disabled={Boolean(problem)}>
                    Unpublish
                  </DropdownMenuItem>
                )}
                {viewer.canReadAudit ? (
                  <DropdownMenuItem asChild>
                    <Link to={`/settings/activity?objectId=${post.id}`}>See its activity</Link>
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem destructive onSelect={askToDelete}>
                  Delete {noun}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      <form
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty && !problem) save();
        }}
      >
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="gap-4 overflow-x-auto overflow-y-hidden whitespace-nowrap sm:gap-6">
            <TabsTrigger value="read">Read</TabsTrigger>
            <TabsTrigger value="edit">Edit</TabsTrigger>
            <TabsTrigger value="readers">Who can read it</TabsTrigger>
            {history ? <TabsTrigger value="history">History</TabsTrigger> : null}
          </TabsList>

          <TabsContent value="read">
            <Reading
              post={post}
              byline={
                <>
                  {byline}
                  <span className="mt-1 flex items-center gap-2">
                    {isDraft ? "Once published:" : "Readers:"}{" "}
                    <Audience target={post} options={audienceOptions.data} />
                  </span>
                </>
              }
            />
          </TabsContent>

          <TabsContent value="edit" className="flex max-w-4xl flex-col gap-4">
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
            <MarkdownEditor
              value={draft.body}
              onChange={(body) => edit({ body })}
              placeholder={placeholder}
            />
            <Field>
              <FieldLabel>Summary</FieldLabel>
              <FieldControl>
                <Input
                  value={draft.summary}
                  onChange={(event) => edit({ summary: event.target.value })}
                  maxLength={2000}
                />
              </FieldControl>
              <FieldDescription>{summaryHint}</FieldDescription>
            </Field>
          </TabsContent>

          <TabsContent value="readers">
            <Card className="flex max-w-2xl flex-col gap-4 p-5">
              <AudienceFields
                draft={draft}
                edit={edit}
                options={audienceOptions.data}
                error={audienceOptions.error}
                noun={`${noun}s`}
              />
            </Card>
          </TabsContent>

          {history ? <TabsContent value="history">{history}</TabsContent> : null}
        </Tabs>

        <SaveBar dirty={dirty} saving={update.isPending} onDiscard={discard} problem={problem} />
      </form>
      {dialog}
    </Stack>
  );
}
