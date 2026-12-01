import * as React from "react";
import { toast } from "sonner";
import {
  BookmarkIcon,
  FolderIcon,
  GitForkIcon,
  GlobeIcon,
  HistoryIcon,
  InfoIcon,
  Loader2Icon,
  LockIcon,
  MessageSquareIcon,
  PencilIcon,
  RefreshCwIcon,
  SearchXIcon,
  StarIcon,
  XIcon,
} from "lucide-react";
import { api, toAppError } from "@/lib/ipc";
import { displayTitle, primaryLanguage } from "@/lib/gist";
import { COLLECTION_COLORS } from "@/lib/collectionColors";
import type { Tab } from "@/lib/tabs";
import type { GistSummary } from "@/lib/types";
import { cn, formatDate, relativeTime } from "@/lib/utils";
import { queryClient, qk, useCollections, useGistDetail, useGists } from "@/hooks/queries";
import { useExplorer, type Scope } from "@/stores/explorer";
import { useDrafts } from "@/stores/drafts";
import { useSettings } from "@/stores/settings";
import { useWorkspace } from "@/stores/workspace";
import { Avatar, EmptyState, ErrorState, Splitter } from "@/components/common";
import { CopyButton } from "@/components/CopyButton";
import { GistMoreMenu } from "@/components/GistCard";
import { useGistActions } from "@/components/GistActions";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator, MenuShortcut } from "@/components/ui/menu";
import { LineTabsList, LineTabsTrigger, Skeleton, Tabs, TabsContent, Tooltip } from "@/components/ui/misc";
import { GistViewer, ReaderColumn } from "@/components/workspace/GistViewer";
import { GistEditor } from "@/components/workspace/GistEditor";
import { CommentsPanel } from "@/components/detail/CommentsPanel";
import { RevisionsPanel } from "@/components/detail/RevisionsPanel";
import { ForksPanel, InfoPanel } from "@/components/detail/InfoPanel";

function useWindowWidth() {
  const [w, setW] = React.useState(window.innerWidth);
  React.useEffect(() => {
    const h = () => setW(window.innerWidth);
    window.addEventListener("resize", h);
    return () => window.removeEventListener("resize", h);
  }, []);
  return w;
}

function DetailsPanel({ tab, summary, overlay }: { tab: Tab; summary: GistSummary; overlay: boolean }) {
  const q = useGistDetail(summary);
  const width = useSettings((s) => s.settings.detailsPanelWidth);
  const setLocal = useSettings((s) => s.setLocal);
  const update = useSettings((s) => s.update);
  const ws = useWorkspace.getState();
  // Forks moved into Info; an old persisted "forks" section opens Info.
  const value = tab.detailsTab === "forks" ? "info" : (tab.detailsTab ?? "comments");
  return (
    <>
      {!overlay && (
        <Splitter
          onDrag={(dx) => setLocal({ detailsPanelWidth: Math.min(760, Math.max(280, useSettings.getState().settings.detailsPanelWidth - dx)) })}
          onDragEnd={() => update({ detailsPanelWidth: useSettings.getState().settings.detailsPanelWidth })}
        />
      )}
      <aside
        aria-label="Gist details"
        className={cn("flex min-h-0 flex-col border-l bg-background", overlay ? "absolute inset-y-0 right-0 z-20 shadow-xl" : "shrink-0")}
        style={{ width: overlay ? Math.min(width, 380) : width }}
      >
        <Tabs value={value} onValueChange={(v) => ws.update(tab.id, { detailsTab: v as Tab["detailsTab"] })} className="flex min-h-0 flex-1 flex-col">
          <div className="flex h-11 shrink-0 items-stretch border-b pr-2.5 pl-5">
            <LineTabsList className="h-11 flex-1 gap-5 border-0 px-0">
              <LineTabsTrigger value="comments" className="h-11 text-[13.5px]">
                Comments{summary.comments > 0 && <span className="font-normal text-muted-foreground">{summary.comments}</span>}
              </LineTabsTrigger>
              <LineTabsTrigger value="history" className="h-11 text-[13.5px]">
                History{q.data && q.data.history.length > 0 && <span className="font-normal text-muted-foreground">{q.data.history.length}</span>}
              </LineTabsTrigger>
              <LineTabsTrigger value="info" className="h-11 text-[13.5px]">
                Info
              </LineTabsTrigger>
            </LineTabsList>
            <Tooltip content="Close details" shortcut="Ctrl+Alt+B">
              <Button variant="ghost" size="icon-sm" className="self-center text-muted-foreground" aria-label="Close details" onClick={() => ws.update(tab.id, { detailsOpen: false })}>
                <XIcon />
              </Button>
            </Tooltip>
          </div>
          <div className="min-h-0 flex-1">
            <TabsContent value="comments" className="h-full">
              <CommentsPanel gist={summary} />
            </TabsContent>
            <TabsContent value="history" className="h-full">
              {q.data ? <RevisionsPanel detail={q.data} /> : <Skeleton className="m-4 h-40" />}
            </TabsContent>
            <TabsContent value="info" className="h-full overflow-y-auto">
              {q.data ? <InfoPanel detail={{ ...q.data, summary }} /> : <Skeleton className="m-4 h-40" />}
              <section className="border-t" aria-label="Forks">
                <h3 className="px-5 pt-4 text-[13px] font-semibold">Forks</h3>
                <ForksPanel gist={summary} />
              </section>
            </TabsContent>
          </div>
        </Tabs>
      </aside>
    </>
  );
}

export function GistTab({ tab }: { tab: Tab }) {
  const { data: gists, isLoading: listLoading } = useGists();
  const summary = React.useMemo(() => gists?.find((g) => g.id === tab.gistId), [gists, tab.gistId]);
  const draft = useDrafts((s) => (tab.draftId ? s.drafts[tab.draftId] : undefined));
  const detailsDefault = useSettings((s) => s.settings.detailsOpenByDefault);
  const showExt = useSettings((s) => s.settings.showExtensions);
  const readingWidth = useSettings((s) => s.settings.readingWidth);
  const readingMax = readingWidth === "narrow" ? 720 : readingWidth === "comfortable" ? 900 : null;
  const { data: collections } = useCollections();
  const width = useWindowWidth();
  const ws = useWorkspace.getState();
  const actions = useGistActions();
  const q = useGistDetail(summary ?? null);
  const [refreshing, setRefreshing] = React.useState(false);
  const [entering, setEntering] = React.useState(false);

  // Count a view after a short dwell (not while flicking through tabs).
  React.useEffect(() => {
    if (!summary) return;
    const t = setTimeout(() => {
      api.recordView(summary.id).catch(() => {});
      queryClient.setQueryData<GistSummary[]>(qk.gists, (old) =>
        old?.map((g) => (g.id === summary.id ? { ...g, viewCount: g.viewCount + 1, lastViewedAt: new Date().toISOString() } : g)),
      );
    }, 800);
    return () => clearTimeout(t);
  }, [summary?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const editing = !!tab.editing && !!tab.draftId && !!draft;

  const startEdit = async () => {
    if (!summary?.isMine) return toast.error("You can only edit your own gists", { description: "Fork it to make your own copy." });
    setEntering(true);
    try {
      const d = await api.getGist(summary.id, true);
      if (d.offline) toast.warning("Editing offline", { description: "Your draft is saved on this PC. Saving to GitHub will check for conflicts." });
      if (d.files.some((f) => f.truncated || f.tooLarge || f.binary)) toast.info("Some files can't be edited here and will be kept unchanged.");
      const draftId = useDrafts.getState().createEdit(d);
      ws.attachDraft(tab.id, draftId, true);
    } catch (e) {
      toast.error("Can't edit this gist", { description: toAppError(e).message });
    } finally {
      setEntering(false);
    }
  };

  const refresh = async () => {
    if (!summary) return;
    setRefreshing(true);
    try {
      const d = await api.getGist(summary.id, true);
      queryClient.setQueryData(qk.gist(summary.id, summary.updatedAt), d);
      queryClient.invalidateQueries({ queryKey: qk.comments(summary.id) });
      if (d.summary.updatedAt !== summary.updatedAt) queryClient.invalidateQueries({ queryKey: qk.gists });
    } catch {
      /* shown by query state */
    } finally {
      setRefreshing(false);
    }
  };

  if (!summary) {
    if (listLoading) return <Skeleton className="m-6 h-40" />;
    if (editing) {
      // Gist missing locally, but a draft exists: keep the work reachable.
      return <GistEditor draftId={tab.draftId!} onExit={() => ws.attachDraft(tab.id, undefined, false)} active />;
    }
    return (
      <EmptyState
        icon={SearchXIcon}
        title="This gist isn't available"
        description="It may have been deleted on GitHub, or it belongs to a different account. Your local data is unchanged."
        action={
          <Button variant="outline" size="sm" onClick={() => ws.close(tab.id)}>
            Close tab
          </Button>
        }
      />
    );
  }

  const detailsOpen = tab.detailsOpen ?? detailsDefault;
  const detailsTab = tab.detailsTab === "forks" ? "info" : (tab.detailsTab ?? "comments");
  const overlay = width < 1200;
  const title = displayTitle(summary, showExt);
  const activeFile = summary.files.find((f) => f.filename === tab.activeFile)?.filename ?? summary.files[0]?.filename;
  /** Comments / History / Info open the inspector on that section, or close it when it's already showing. */
  const toggleDetails = (section: "comments" | "history" | "info") => {
    if (detailsOpen && detailsTab === section) ws.update(tab.id, { detailsOpen: false });
    else ws.update(tab.id, { detailsOpen: true, detailsTab: section });
  };
  const cols = (collections ?? []).filter((c) => summary.collectionIds.includes(c.id));
  const showCollection = (id: number) => {
    useExplorer.getState().setScope(`collection:${id}` as Scope);
    ws.openLibrary();
  };

  const header = (
    <header className="pt-[30px]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground">
        {cols.map((c) => (
          <React.Fragment key={c.id}>
            <button
              className="inline-flex items-center gap-1.5 rounded outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => showCollection(c.id)}
              title={`Show the ${c.name} collection in the Library`}
            >
              <FolderIcon className="size-3.5" style={{ color: COLLECTION_COLORS[c.color] ?? COLLECTION_COLORS.blue }} />
              {c.name}
            </button>
            <span aria-hidden>·</span>
          </React.Fragment>
        ))}
        <span>{primaryLanguage(summary) ?? "Text"}</span>
        <span aria-hidden>·</span>
        <span
          className="inline-flex items-center gap-1"
          title={summary.public ? "Public — listed on your profile and discoverable" : "Secret — unlisted, but anyone with the link can view it"}
        >
          {summary.public ? <GlobeIcon className="size-3" /> : <LockIcon className="size-3" />}
          {summary.public ? "Public" : "Secret"}
        </span>
        {summary.files.length > 1 && (
          <>
            <span aria-hidden>·</span>
            <span>{summary.files.length} files</span>
          </>
        )}
        <span aria-hidden>·</span>
        <span title={formatDate(summary.updatedAt, true)}>Updated {relativeTime(summary.updatedAt)}</span>
        {summary.copyCount > 0 && (
          <>
            <span aria-hidden>·</span>
            <span>
              Copied {summary.copyCount} time{summary.copyCount === 1 ? "" : "s"}
            </span>
          </>
        )}
        {!summary.isMine && summary.owner && (
          <>
            <span aria-hidden>·</span>
            <span className="inline-flex items-center gap-1.5">
              <Avatar src={summary.owner.avatarUrl} login={summary.owner.login} size={14} />
              {summary.owner.login}
            </span>
          </>
        )}
      </div>
      <h1 className="selectable mt-2.5 text-[27px] leading-[1.3] font-semibold tracking-[-0.012em] break-words" title={summary.files.map((f) => f.filename).join(", ")}>
        {title}
      </h1>
        <div className="mt-[18px] flex flex-wrap items-center gap-1.5">
          {/* While editing, the editor's file row offers "Copy saved" and "Copy draft". */}
          {!editing && <CopyButton gist={summary} primary filename={activeFile} labelText={summary.files.length > 1 ? "Copy file" : "Copy"} />}
          {!editing &&
            (summary.isMine ? (
              <Tooltip content="Edit in this tab" shortcut="Ctrl+E">
                <Button variant="outline" onClick={startEdit} disabled={entering}>
                  {entering ? <Loader2Icon className="animate-spin" /> : <PencilIcon />} Edit
                </Button>
              </Tooltip>
            ) : (
              <Button variant="outline" onClick={() => actions.fork(summary)}>
                <GitForkIcon /> Fork
              </Button>
            ))}
          <Tooltip content={summary.isStarred ? "Unstar on GitHub" : "Star on GitHub"}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={summary.isStarred ? "Unstar" : "Star"}
              aria-pressed={summary.isStarred}
              className={cn("text-muted-foreground", summary.isStarred && "text-star hover:text-star")}
              onClick={() => actions.toggleStar(summary)}
            >
              <StarIcon className={cn(summary.isStarred && "fill-current")} />
            </Button>
          </Tooltip>
          <Tooltip content={summary.favorite ? "Remove bookmark" : "Bookmark (Favorites, on this PC)"} shortcut="Ctrl+D">
            <Button
              variant="ghost"
              size="icon"
              aria-label={summary.favorite ? "Remove bookmark" : "Bookmark"}
              aria-pressed={summary.favorite}
              className={cn("text-muted-foreground", summary.favorite && "text-primary hover:text-primary")}
              onClick={() => actions.toggleFavorite(summary)}
            >
              <BookmarkIcon className={cn(summary.favorite && "fill-current")} />
            </Button>
          </Tooltip>
          <div className="flex-1" />
          <Tooltip content={detailsOpen && detailsTab === "comments" ? "Hide comments" : "Show comments"}>
            <Button
              variant="ghost"
              className={cn("gap-1.5 px-2 font-normal", detailsOpen && detailsTab === "comments" && "bg-accent")}
              aria-label={summary.comments > 0 ? "Comments " + summary.comments : "Comments"}
              aria-pressed={detailsOpen && detailsTab === "comments"}
              onClick={() => toggleDetails("comments")}
            >
              <MessageSquareIcon className="text-muted-foreground" />
              <span className="hidden sm:inline">Comments</span>
              {summary.comments > 0 && (
                <>
                  {" "}
                  <span className="text-muted-foreground">{summary.comments}</span>
                </>
              )}
            </Button>
          </Tooltip>
          <Tooltip content={detailsOpen && detailsTab === "history" ? "Hide history" : "Show revision history"}>
            <Button
              variant="ghost"
              className={cn("gap-1.5 px-2 font-normal", detailsOpen && detailsTab === "history" && "bg-accent")}
              aria-label="History"
              aria-pressed={detailsOpen && detailsTab === "history"}
              onClick={() => toggleDetails("history")}
            >
              <HistoryIcon className="text-muted-foreground" />
              <span className="hidden sm:inline">History</span>
            </Button>
          </Tooltip>
          <GistMoreMenu
            gist={summary}
            className="size-8 text-muted-foreground"
            leading={
              <>
                <DropdownMenuItem onSelect={() => toggleDetails("info")}>
                  <InfoIcon /> Details &amp; info <MenuShortcut>Ctrl+Alt+B</MenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem disabled={refreshing} onSelect={() => void refresh()}>
                  <RefreshCwIcon /> Reload from GitHub
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            }
          />
        </div>
    </header>
  );

  return (
    <div className="relative flex h-full min-h-0">
      <div className="h-full min-w-0 flex-1">
        {editing ? (
          <div className="flex h-full min-h-0 flex-col">
            <ReaderColumn>
              {header}
              <div className="mt-[18px] border-b" />
            </ReaderColumn>
            <div className="min-h-0 flex-1 lg:px-5" style={readingMax ? { maxWidth: readingMax + 96 } : undefined}>
              <GistEditor draftId={tab.draftId!} summary={summary} onExit={() => ws.attachDraft(tab.id, undefined, false)} active />
            </div>
          </div>
        ) : q.data ? (
          <GistViewer tab={tab} summary={summary} detail={q.data} header={header} active />
        ) : (
          <ReaderColumn>
            {header}
            {q.isError ? (
              <ErrorState error={q.error} onRetry={() => q.refetch()} className="mt-6" />
            ) : (
              <div className="space-y-3 pt-8">
                {Array.from({ length: 10 }).map((_, i) => (
                  <Skeleton key={i} className="h-3" style={{ width: `${30 + ((i * 37) % 60)}%` }} />
                ))}
              </div>
            )}
          </ReaderColumn>
        )}
      </div>
      {detailsOpen && <DetailsPanel tab={tab} summary={summary} overlay={overlay} />}
    </div>
  );
}

/** Opens a gist in a (permanent) tab and starts editing it. */
export async function editGist(gistId: string) {
  const g = queryClient.getQueryData<GistSummary[]>(qk.gists)?.find((x) => x.id === gistId);
  if (!g?.isMine) {
    toast.error("You can only edit your own gists", { description: "Fork it to make your own copy." });
    return;
  }
  const w = useWorkspace.getState();
  w.openGist(gistId, "permanent");
  const tab = useWorkspace.getState().tabs.find((t) => t.kind === "gist" && t.gistId === gistId);
  if (!tab || (tab.editing && tab.draftId)) return;
  try {
    const d = await api.getGist(g.id, true);
    const draftId = useDrafts.getState().createEdit(d);
    useWorkspace.getState().attachDraft(tab.id, draftId, true);
  } catch (e) {
    toast.error("Can't edit this gist", { description: toAppError(e).message });
  }
}

/** Starts editing the active gist tab (Ctrl+E). */
export async function editActiveGist() {
  const w = useWorkspace.getState();
  const tab = w.tabs.find((t) => t.id === w.activeId);
  if (tab?.kind === "gist" && tab.gistId && !tab.editing) await editGist(tab.gistId);
}
