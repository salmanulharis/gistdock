import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  Loader2Icon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  ReplyIcon,
  SendIcon,
  Trash2Icon,
} from "lucide-react";
import { api } from "@/lib/ipc";
import { buildReply, commentUrl, insertMention, mentionAt, mentionCandidates } from "@/lib/comments";
import type { Comment, GistSummary } from "@/lib/types";
import { cn, formatDate, relativeTime } from "@/lib/utils";
import { queryClient, qk, reportError, useAuth } from "@/hooks/queries";
import { copyText } from "@/hooks/useCopy";
import { confirmAction } from "@/stores/ui";
import { Markdown } from "../Markdown";
import { Avatar, EmptyState, ErrorState } from "../common";
import { Button } from "../ui/button";
import { Textarea } from "../ui/input";
import { Badge, Skeleton, Tooltip } from "../ui/misc";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../ui/menu";

/** One-click copy of a comment exactly as written (its Markdown source), with a short check mark. */
function CommentCopyButton({ text, author }: { text: string; author: string }) {
  const [done, setDone] = React.useState(false);
  React.useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1400);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <Tooltip content={done ? "Copied" : "Copy comment"}>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Copy comment by ${author}`}
        className={cn("text-tertiary hover:text-foreground", done && "text-success hover:text-success")}
        onClick={async () => setDone(await copyText(text, undefined, "Comment copied"))}
      >
        {done ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </Tooltip>
  );
}

function Composer({
  value,
  onChange,
  onSubmit,
  onCancel,
  busy,
  candidates,
  submitLabel,
  textareaRef,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  busy: boolean;
  candidates: string[];
  submitLabel: string;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  autoFocus?: boolean;
}) {
  const [tab, setTab] = React.useState<"write" | "preview">("write");
  const [mention, setMention] = React.useState<{ start: number; query: string } | null>(null);
  const [hi, setHi] = React.useState(0);
  const localRef = React.useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? localRef;

  const matches = mention
    ? candidates.filter((c) => c.toLowerCase().startsWith(mention.query.toLowerCase())).slice(0, 6)
    : [];

  const updateMention = (el: HTMLTextAreaElement) => {
    setMention(mentionAt(el.value, el.selectionStart));
    setHi(0);
  };

  const pick = (login: string) => {
    const el = ref.current;
    if (!el || !mention) return;
    const r = insertMention(value, mention.start, el.selectionStart, login);
    onChange(r.text);
    setMention(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(r.caret, r.caret);
    });
  };

  return (
    <div className="rounded-lg border bg-background shadow-xs focus-within:ring-2 focus-within:ring-ring/30">
      <div className="flex items-center gap-1 border-b px-2 py-1">
        {(["write", "preview"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded px-2 py-0.5 text-[12px] font-medium capitalize ${tab === t ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {t}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-muted-foreground">Markdown supported · @ to mention</span>
      </div>
      <div className="relative">
        {tab === "write" ? (
          <Textarea
            ref={ref}
            value={value}
            autoFocus={autoFocus}
            placeholder="Leave a comment…"
            className="min-h-24 resize-y rounded-none border-0 shadow-none focus-visible:ring-0"
            onChange={(e) => {
              onChange(e.target.value);
              updateMention(e.target);
            }}
            onClick={(e) => updateMention(e.currentTarget)}
            onKeyDown={(e) => {
              if (matches.length) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHi((h) => (h + 1) % matches.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHi((h) => (h - 1 + matches.length) % matches.length);
                  return;
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  pick(matches[hi]);
                  return;
                }
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setMention(null);
                  return;
                }
              }
              if (e.key === "Enter" && e.ctrlKey) {
                e.preventDefault();
                onSubmit();
              }
            }}
          />
        ) : (
          <div className="min-h-24 px-3 py-2">
            {value.trim() ? <Markdown source={value} /> : <p className="text-[13px] text-muted-foreground">Nothing to preview.</p>}
          </div>
        )}
        {matches.length > 0 && tab === "write" && (
          <div className="absolute bottom-full left-2 z-20 mb-1 w-56 rounded-lg border bg-popover p-1 shadow-lg">
            {matches.map((m, i) => (
              <button
                key={m}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(m);
                }}
                className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[13px] ${i === hi ? "bg-accent" : ""}`}
              >
                @{m}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex items-center justify-end gap-2 border-t px-2 py-1.5">
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Tooltip content={submitLabel} shortcut="Ctrl+Enter">
          <Button size="sm" disabled={busy || !value.trim()} onClick={onSubmit}>
            {busy ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
            {submitLabel}
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

function CommentCard({
  comment,
  gist,
  me,
  candidates,
  onReply,
}: {
  comment: Comment;
  gist: GistSummary;
  me: string | null;
  candidates: string[];
  onReply: (c: Comment) => void;
}) {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(comment.body);
  const isAuthor = !!me && comment.user?.login === me;
  const canDelete = isAuthor || (gist.isMine && !!me);

  const save = useMutation({
    mutationFn: () => api.updateComment(gist.id, comment.id, draft),
    onSuccess: (c) => {
      queryClient.setQueryData<Comment[]>(qk.comments(gist.id), (old) => old?.map((x) => (x.id === c.id ? c : x)));
      setEditing(false);
      toast.success("Comment updated");
    },
    onError: (e) => reportError(e, "Could not update comment"),
  });

  const remove = async () => {
    const ok = await confirmAction({
      title: "Delete this comment?",
      description: "The comment will be permanently removed from GitHub.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deleteComment(gist.id, comment.id);
      queryClient.setQueryData<Comment[]>(qk.comments(gist.id), (old) => old?.filter((x) => x.id !== comment.id));
      toast.success("Comment deleted");
    } catch (e) {
      reportError(e, "Could not delete comment");
    }
  };

  const edited = comment.updatedAt && comment.updatedAt !== comment.createdAt;

  return (
    <article className="group border-t py-3">
      <div className="min-w-0">
        <header className="flex items-center gap-2 text-[13px]">
          <Avatar src={comment.user?.avatarUrl} login={comment.user?.login} size={24} />
          <span className="font-semibold">{comment.user?.login ?? "ghost"}</span>
          {comment.user?.login === gist.owner?.login && <Badge variant="outline">Author</Badge>}
          <span className="text-[12px] text-tertiary" title={formatDate(comment.createdAt, true)}>
            {relativeTime(comment.createdAt)}
          </span>
          {edited && (
            <span className="text-[12px] text-tertiary" title={`Edited ${formatDate(comment.updatedAt, true)}`}>
              · edited
            </span>
          )}
          <div className="ml-auto flex items-center gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 has-[[data-state=open]]:opacity-100">
            <Tooltip content="Reply: posts a new comment that @mentions and quotes the author (GitHub comments are one flat list)">
              <Button variant="ghost" size="icon-xs" aria-label="Reply" onClick={() => onReply(comment)}>
                <ReplyIcon />
              </Button>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-xs" aria-label="Comment actions">
                  <MoreHorizontalIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => api.openExternal(commentUrl(gist.htmlUrl, comment.id)).catch(reportError)}>
                  <ExternalLinkIcon /> Open on GitHub
                </DropdownMenuItem>
                {(isAuthor || canDelete) && <DropdownMenuSeparator />}
                {isAuthor && (
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    <PencilIcon /> Edit
                  </DropdownMenuItem>
                )}
                {canDelete && (
                  <DropdownMenuItem variant="destructive" onSelect={remove}>
                    <Trash2Icon /> Delete
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <CommentCopyButton text={comment.body} author={comment.user?.login ?? "ghost"} />
        </header>
        <div className="mt-1.5 pl-8 text-[14px] leading-[21px] text-reading [&_.markdown-body]:text-[14px] [&_.markdown-body]:leading-[21px]">
          {editing ? (
            <Composer
              value={draft}
              onChange={setDraft}
              onSubmit={() => save.mutate()}
              onCancel={() => {
                setEditing(false);
                setDraft(comment.body);
              }}
              busy={save.isPending}
              candidates={candidates}
              submitLabel="Save"
              autoFocus
            />
          ) : (
            <Markdown source={comment.body} />
          )}
        </div>
      </div>
    </article>
  );
}

export function CommentsPanel({ gist }: { gist: GistSummary }) {
  const { data: auth } = useAuth();
  const me = auth?.account?.login ?? null;
  const q = useQuery({ queryKey: qk.comments(gist.id), queryFn: () => api.listComments(gist.id), staleTime: 60_000 });
  const [draft, setDraft] = React.useState("");
  // The composer appears on demand (Add comment / Reply), or while a draft exists.
  const [composing, setComposing] = React.useState(false);
  const showComposer = composing || draft.length > 0;
  const textRef = React.useRef<HTMLTextAreaElement>(null);
  const bottomRef = React.useRef<HTMLDivElement>(null);
  const candidates = React.useMemo(() => mentionCandidates(q.data ?? [], [gist.owner?.login], me), [q.data, gist.owner, me]);

  const post = useMutation({
    mutationFn: () => api.createComment(gist.id, draft),
    onSuccess: (c) => {
      queryClient.setQueryData<Comment[]>(qk.comments(gist.id), (old) => [...(old ?? []), c]);
      setDraft("");
      setComposing(false);
      toast.success("Comment posted");
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }));
    },
    onError: (e) => reportError(e, "Could not post comment"),
  });

  const reply = (c: Comment) => {
    setComposing(true);
    setDraft((d) => (d.trim() ? `${d}\n\n${buildReply(c)}` : buildReply(c)));
    requestAnimationFrame(() => {
      const el = textRef.current;
      if (el) {
        el.focus();
        const pos = (c.user?.login?.length ?? 0) + 2;
        el.setSelectionRange(pos, pos);
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    });
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="px-[16px] pt-[8px] pb-[16px]">
        {showComposer ? (
          <div ref={bottomRef} className="pb-2">
            <Composer
              value={draft}
              onChange={setDraft}
              onSubmit={() => post.mutate()}
              onCancel={() => {
                setDraft("");
                setComposing(false);
              }}
              busy={post.isPending}
              candidates={candidates}
              submitLabel="Comment"
              textareaRef={textRef}
              autoFocus
            />
          </div>
        ) : (
          <Button variant="ghost" className="mb-[16px] h-[32px] bg-chip px-[10px] font-normal text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => setComposing(true)}>
            <PlusIcon /> Add comment
          </Button>
        )}

        {q.isLoading ? (
          <div className="space-y-4 pt-3">
            {[0, 1].map((i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-10" />
              </div>
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.data!.length === 0 ? (
          <EmptyState icon={MessageSquareIcon} title="No comments yet" description="Comments are public on GitHub." className="py-8" />
        ) : (
          <div className="pt-1">
            {q.data!.map((c) => (
              <CommentCard key={c.id} comment={c} gist={gist} me={me} candidates={candidates} onReply={reply} />
            ))}
          </div>
        )}

        {!!q.data?.length && <p className="pt-2 text-[12px] text-tertiary">Comments are public on GitHub.</p>}
      </div>
    </div>
  );
}
