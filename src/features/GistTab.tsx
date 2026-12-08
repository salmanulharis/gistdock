import * as React from "react";
import { toast } from "sonner";
import {
  ArrowLeftIcon,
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
import { Tabs as TabsPrimitive } from "radix-ui";
import { api, toAppError } from "@/lib/ipc";
import { displayTitle, primaryLanguage } from "@/lib/gist";
import { isTextLanguage } from "@/lib/languages";
import { COLLECTION_COLORS } from "@/lib/collectionColors";
import { clamp, detailsMode, maxPanelWidth, type DetailsMode } from "@/lib/layout";
import type { Tab } from "@/lib/tabs";
import type { GistSummary } from "@/lib/types";
import { cn, formatBytes, formatDate, relativeTime } from "@/lib/utils";
import { queryClient, qk, useCollections, useGistDetail, useGists } from "@/hooks/queries";
import { useExplorer, type Scope } from "@/stores/explorer";
import { useDrafts } from "@/stores/drafts";
import { PANEL_DEFAULT, PANEL_MAX, PANEL_MIN, useSettings } from "@/stores/settings";
import { askChoice } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { Avatar, EmptyState, ErrorState, Splitter } from "@/components/common";
import { CopyButton } from "@/components/CopyButton";
import { GistMoreMenu } from "@/components/GistCard";
import { useGistActions } from "@/components/GistActions";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator, MenuShortcut } from "@/components/ui/menu";
import { Skeleton, Tabs, TabsContent, Tooltip } from "@/components/ui/misc";
import { GistViewer, ReaderColumn, type ViewControls } from "@/components/workspace/GistViewer";
import { GistEditor } from "@/components/workspace/GistEditor";
import { CommentsPanel } from "@/components/detail/CommentsPanel";
import { RevisionsPanel } from "@/components/detail/RevisionsPanel";
import { ForksPanel, InfoPanel } from "@/components/detail/InfoPanel";

type Section = "comments" | "history" | "info";

/** Comments · History · Info as a small segmented switch (Radix tabs underneath). */
function SectionSwitch({ summary, historyCount, onActiveClick }: { summary: GistSummary; historyCount?: number; onActiveClick?: () => void }) {
  const trigger = "h-[26px] rounded-[5px] px-[10px] text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-background data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-xs";
  const click = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (onActiveClick && e.currentTarget.dataset.state === "active") onActiveClick();
  };
  return (
    <TabsPrimitive.List aria-label="Gist details" className="inline-flex shrink-0 items-center rounded-md bg-chip p-0.5">
      <TabsPrimitive.Trigger value="comments" className={trigger} onClick={click}>
        Comments{summary.comments > 0 && <span className="ml-1 font-normal text-muted-foreground">{summary.comments}</span>}
      </TabsPrimitive.Trigger>
      <TabsPrimitive.Trigger value="history" className={trigger} onClick={click}>
        History{historyCount ? <span className="ml-1 font-normal text-muted-foreground">{historyCount}</span> : null}
      </TabsPrimitive.Trigger>
      <TabsPrimitive.Trigger value="info" className={trigger} onClick={click}>
        Info
      </TabsPrimitive.Trigger>
    </TabsPrimitive.List>
  );
}

/**
 * Comments, History and Info. Side by side with the reader when the reader
 * keeps 640 px; otherwise in place of the reader under a bar with Back to
 * reader. One element in both modes, so switching modes keeps the section,
 * its scroll position and an open comment composer.
 */
function DetailsPanel({
  tab,
  summary,
  title,
  mode,
  space,
  onBack,
  backRef,
}: {
  tab: Tab;
  summary: GistSummary;
  title: string;
  mode: DetailsMode;
  space: number;
  onBack: () => void;
  backRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const q = useGistDetail(summary);
  const width = useSettings((s) => s.settings.detailsPanelWidth);
  const setLocal = useSettings((s) => s.setLocal);
  const update = useSettings((s) => s.update);
  const ws = useWorkspace.getState();
  const replace = mode === "replace";
  // Forks moved into Info; an old persisted "forks" section opens Info.
  const value = tab.detailsTab === "forks" ? "info" : (tab.detailsTab ?? "comments");
  const historyCount = q.data?.history.length;
  const panelW = clamp(width, PANEL_MIN, PANEL_MAX);
  return (
    <>
      {!replace && (
        <Splitter
          label="Resize details panel"
          onDrag={(dx) => setLocal({ detailsPanelWidth: clamp(useSettings.getState().settings.detailsPanelWidth - dx, PANEL_MIN, maxPanelWidth(space, PANEL_MAX, PANEL_MIN)) })}
          onDragEnd={() => update({ detailsPanelWidth: useSettings.getState().settings.detailsPanelWidth })}
          onReset={() => update({ detailsPanelWidth: PANEL_DEFAULT })}
        />
      )}
      <aside
        aria-label="Gist details"
        data-mode={replace ? "replace" : "side"}
        className={cn("@container flex min-h-0 flex-col", replace ? "absolute inset-0 z-10 bg-background" : "shrink-0 border-l bg-panel")}
        style={replace ? undefined : { width: panelW }}
      >
        <Tabs value={value} onValueChange={(v) => ws.update(tab.id, { detailsTab: v as Tab["detailsTab"] })} className="flex min-h-0 flex-1 flex-col">
          {replace ? (
            <div className="flex shrink-0 items-center gap-[14px] border-b px-[28px] pt-[16px] pb-[14px] @min-[700px]:px-[40px]">
              {/* First focusable element in this mode (keyboard users land here). */}
              <Button ref={backRef} variant="ghost" className="h-[32px] shrink-0 gap-1.5 bg-chip px-[12px] font-semibold hover:bg-accent" onClick={onBack} aria-keyshortcuts="Escape">
                <ArrowLeftIcon /> Back to reader
              </Button>
              <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground" title={title}>
                {title}
              </span>
              <SectionSwitch summary={summary} historyCount={historyCount} onActiveClick={onBack} />
            </div>
          ) : (
            <div className="flex shrink-0 items-center gap-1.5 pt-[12px] pr-[12px] pb-[8px] pl-[16px]">
              <SectionSwitch summary={summary} historyCount={historyCount} />
              <div className="flex-1" />
              <Tooltip content="Close details" shortcut="Ctrl+Alt+B">
                <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Close details" onClick={onBack}>
                  <XIcon />
                </Button>
              </Tooltip>
            </div>
          )}
          {/* Same element in both modes (state is kept); centred like the reader when in place. */}
          <div className={cn("min-h-0 flex-1", replace && "mx-auto w-full max-w-[712px] pt-3")}>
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
          {replace && (
            <p className="mx-auto w-full max-w-[712px] shrink-0 px-4 pt-2 pb-3 text-[12.5px] text-tertiary">
              Your reading position and selection are kept. Esc also returns.
            </p>
          )}
        </Tabs>
      </aside>
    </>
  );
}

/**
 * Text selection inside an element, so it can be put back after the details
 * replace the reader. Not inside CodeMirror (Raw and Code views): the editor
 * keeps its own selection, and putting a DOM selection back into it would move
 * the focus there.
 */
function saveSelection(root: HTMLElement | null): Range[] {
  const sel = window.getSelection();
  if (!root || !sel || sel.rangeCount === 0 || sel.isCollapsed) return [];
  const out: Range[] = [];
  for (let i = 0; i < sel.rangeCount; i++) {
    const r = sel.getRangeAt(i);
    const node = r.commonAncestorContainer;
    const el = node instanceof Element ? node : node.parentElement;
    if (root.contains(node) && !el?.closest(".cm-editor")) out.push(r.cloneRange());
  }
  return out;
}
function restoreSelection(ranges: Range[]) {
  const sel = window.getSelection();
  if (!sel || !ranges.length || !ranges[0].startContainer.isConnected) return;
  sel.removeAllRanges();
  for (const r of ranges) sel.addRange(r);
}

export function GistTab({ tab }: { tab: Tab }) {
  const { data: gists, isLoading: listLoading } = useGists();
  const summary = React.useMemo(() => gists?.find((g) => g.id === tab.gistId), [gists, tab.gistId]);
  const draft = useDrafts((s) => (tab.draftId ? s.drafts[tab.draftId] : undefined));
  const detailsDefault = useSettings((s) => s.settings.detailsOpenByDefault);
  const showExt = useSettings((s) => s.settings.showExtensions);
  const panelWidth = clamp(useSettings((s) => s.settings.detailsPanelWidth), PANEL_MIN, PANEL_MAX);
  const { data: collections } = useCollections();
  const ws = useWorkspace.getState();
  const actions = useGistActions();
  const q = useGistDetail(summary ?? null);
  const [refreshing, setRefreshing] = React.useState(false);
  const [entering, setEntering] = React.useState(false);

  // The space actually available beside the sidebar: this tab's own width.
  const rootRef = React.useRef<HTMLDivElement>(null);
  const readerRef = React.useRef<HTMLDivElement>(null);
  const backRef = React.useRef<HTMLButtonElement>(null);
  const [space, setSpace] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    // Rounded, not floored: with fractional display scaling clientWidth can read 999 for 1000.
    const measure = () => setSpace(Math.round(el.getBoundingClientRect().width));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [summary ? 1 : 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const modeRef = React.useRef<DetailsMode | null>(null);
  // Hysteresis applies only while the details are open; when closed, the next opening decides afresh.
  const detailsShown = !!summary && (tab.detailsOpen ?? detailsDefault);
  const prevMode = detailsShown ? modeRef.current : null;
  const mode = space > 0 ? detailsMode(space, panelWidth, prevMode) : (prevMode ?? "side");
  modeRef.current = detailsShown ? mode : null;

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
  const detailsOpen = !!summary && (tab.detailsOpen ?? detailsDefault);
  const detailsTab: Section = tab.detailsTab === "forks" ? "info" : ((tab.detailsTab as Section | undefined) ?? "comments");
  const replace = detailsOpen && mode === "replace";

  // In place of the reader: the reader stays mounted (only hidden), so its
  // scroll position survives; the text selection and focus are put back too.
  const opener = React.useRef<HTMLElement | null>(null);
  const saved = React.useRef<{ ranges: Range[]; scroll: { el: Element; top: number }[] } | null>(null);
  const wasReplace = React.useRef(false);
  // Chromium resets a scroller's position when its container is hidden, before
  // any effect can read it, so the last position is recorded while visible.
  const replaceNow = React.useRef(false);
  replaceNow.current = replace;
  const lastScroll = React.useRef(new WeakMap<Element, number>());
  React.useEffect(() => {
    const el = readerRef.current;
    if (!el) return;
    const onScroll = (e: Event) => {
      if (!replaceNow.current && e.target instanceof Element) lastScroll.current.set(e.target, e.target.scrollTop);
    };
    el.addEventListener("scroll", onScroll, true);
    return () => el.removeEventListener("scroll", onScroll, true);
  }, [summary ? 1 : 0]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useLayoutEffect(() => {
    if (replace === wasReplace.current) return;
    wasReplace.current = replace;
    const reader = readerRef.current;
    const putBack = (s: NonNullable<typeof saved.current>) => {
      for (const { el, top } of s.scroll) if (el.isConnected && el.scrollTop !== top) el.scrollTop = top;
    };
    if (replace) {
      const scroll = reader
        ? [...reader.querySelectorAll("[data-reader-scroll], .cm-scroller")].map((el) => ({ el, top: lastScroll.current.get(el) ?? el.scrollTop }))
        : [];
      saved.current = { ranges: saveSelection(reader), scroll };
      requestAnimationFrame(() => backRef.current?.focus({ preventScroll: true }));
    } else {
      const s = saved.current;
      saved.current = null;
      if (s) putBack(s);
      const back = opener.current;
      opener.current = null;
      requestAnimationFrame(() => {
        if (s) putBack(s);
        const fallback = reader?.querySelector<HTMLElement>(`[data-details-button="${detailsTab}"]`) ?? reader?.querySelector<HTMLElement>("[data-reader-scroll], .cm-content");
        const target = back && back.isConnected && reader?.contains(back) ? back : fallback;
        target?.focus({ preventScroll: true });
        if (s) restoreSelection(s.ranges);
      });
    }
  }, [replace]); // eslint-disable-line react-hooks/exhaustive-deps

  const closeDetails = React.useCallback(() => ws.update(tab.id, { detailsOpen: false }), [ws, tab.id]);

  // Esc returns from "in place" details before other Esc handling. From a
  // comment composer it returns only when it is empty, or after confirmation.
  React.useEffect(() => {
    if (!replace) return;
    // Capture phase: runs before an open tooltip swallows the first Esc. Menus,
    // dialogs and selects keep their own Esc; so does the sidebar's filter box.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector("[role=menu],[role=dialog],[role=alertdialog],[data-radix-select-viewport]")) return;
      const t = e.target as HTMLElement | null;
      if (t && t !== document.body && !rootRef.current?.contains(t)) return;
      if (t?.closest("[data-own-escape]")) return; // e.g. renaming a comment title: Esc cancels only that
      if (t instanceof HTMLTextAreaElement && t.value.trim()) {
        e.preventDefault();
        void askChoice({
          title: "Leave your comment?",
          description: "Going back to the reader closes the comment you are writing. It has not been posted.",
          choices: [
            { id: "stay", label: "Keep writing" },
            { id: "back", label: "Discard and go back", variant: "destructive" },
          ],
        }).then((c) => c === "back" && closeDetails());
        return;
      }
      e.preventDefault();
      closeDetails();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [replace, closeDetails]);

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

  const title = displayTitle(summary, showExt);
  const activeFile = summary.files.find((f) => f.filename === tab.activeFile)?.filename ?? summary.files[0]?.filename;
  /** Comments / History / Info open the details on that section, or close them when it's already showing. */
  const toggleDetails = (section: Section) => {
    if (detailsOpen && detailsTab === section) ws.update(tab.id, { detailsOpen: false });
    else {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      ws.update(tab.id, { detailsOpen: true, detailsTab: section });
    }
  };
  const cols = (collections ?? []).filter((c) => summary.collectionIds.includes(c.id));
  const showCollection = (id: number) => {
    useExplorer.getState().setScope(`collection:${id}` as Scope);
    ws.openLibrary();
  };
  const lang = primaryLanguage(summary);
  const size = summary.files.reduce((n, f) => n + (f.size ?? 0), 0);
  const filenames = summary.files.map((f) => f.filename).join(", ");
  // The filename goes in the caption only when it says more than the title (otherwise it's in the tooltips).
  const single = summary.files[0]?.filename ?? "";
  const nameAddsInfo = summary.files.length === 1 && !single.toLowerCase().startsWith(title.toLowerCase());
  const pressed = (s: Section) => detailsOpen && detailsTab === s;

  const header = (view?: ViewControls) => (
    // Fixed above the content in every view (1.2.1): title, caption and the
    // primary actions stay visible while the text scrolls. Left-aligned, full width.
    <header className="shrink-0 border-b px-[var(--reader-pad,28px)] pt-[16px] pb-[12px]">
      <h1 className="selectable line-clamp-2 text-[20px] leading-[28px] font-semibold tracking-[-0.005em] break-words" title={`${title}
${filenames}`}>
        {title}
      </h1>
      <div className="mt-[4px] flex flex-wrap items-center gap-x-[12px] gap-y-0.5 text-[12.5px] leading-[18px] text-muted-foreground">
        {cols.map((c) => (
          <button
            key={c.id}
            className="inline-flex items-center gap-1.5 rounded outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => showCollection(c.id)}
            title={`Show the ${c.name} collection in the Library`}
          >
            <FolderIcon className="size-3.5" style={{ color: COLLECTION_COLORS[c.color] ?? COLLECTION_COLORS.blue }} />
            {c.name}
          </button>
        ))}
        <span
          className="inline-flex items-center gap-[5px]"
          title={summary.public ? "Public — listed on your profile and discoverable" : "Secret — unlisted, but anyone with the link can view it"}
        >
          {summary.public ? <GlobeIcon className="size-3" /> : <LockIcon className="size-3" />}
          {summary.public ? "Public" : "Secret"}
        </span>
        <span title={formatDate(summary.updatedAt, true)}>Updated {relativeTime(summary.updatedAt)}</span>
        {!isTextLanguage(lang) && <span>{lang}</span>}
        {nameAddsInfo && <span className="selectable min-w-0 truncate">{single}</span>}
        {summary.files.length > 1 ? (
          <span title={filenames}>
            {summary.files.length} files · {formatBytes(size)}
          </span>
        ) : (
          <span title={single}>{formatBytes(size)}</span>
        )}
        {summary.copyCount > 0 && (
          <span>
            Copied {summary.copyCount} time{summary.copyCount === 1 ? "" : "s"}
          </span>
        )}
        {!summary.isMine && summary.owner && (
          <span className="inline-flex items-center gap-1.5">
            <Avatar src={summary.owner.avatarUrl} login={summary.owner.login} size={14} />
            {summary.owner.login}
          </span>
        )}
      </div>
      <div className="mt-[12px] flex flex-wrap items-center gap-x-[6px] gap-y-2">
        {/* While editing, the editor's file row offers "Copy saved" and "Copy draft". */}
        {!editing && <CopyButton gist={summary} primary filename={activeFile} labelText={summary.files.length > 1 ? "Copy file" : "Copy"} />}
        {!editing &&
          (summary.isMine ? (
            <Tooltip content="Edit in this tab" shortcut="Ctrl+E">
              <Button variant="ghost" className="h-[32px] bg-chip px-[11px] hover:bg-accent" onClick={startEdit} disabled={entering}>
                {entering ? <Loader2Icon className="animate-spin" /> : <PencilIcon />} Edit
              </Button>
            </Tooltip>
          ) : (
            <Button variant="ghost" className="h-[32px] bg-chip px-[11px] hover:bg-accent" onClick={() => actions.fork(summary)}>
              <GitForkIcon /> Fork
            </Button>
          ))}
        <Tooltip content={summary.isStarred ? "Unstar on GitHub" : "Star on GitHub"}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={summary.isStarred ? "Unstar" : "Star"}
            aria-pressed={summary.isStarred}
            className={cn("size-[30px] text-muted-foreground", summary.isStarred && "text-star hover:text-star")}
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
            className={cn("size-[30px] text-muted-foreground", summary.favorite && "text-primary hover:text-primary")}
            onClick={() => actions.toggleFavorite(summary)}
          >
            <BookmarkIcon className={cn(summary.favorite && "fill-current")} />
          </Button>
        </Tooltip>
        <div className="min-w-2 flex-1" />
        {view?.tools}
        {view?.segmented && <div className="mr-1">{view.segmented}</div>}
        <Tooltip content={pressed("comments") ? "Hide comments" : "Show comments"}>
          <Button
            variant="ghost"
            data-details-button="comments"
            className={cn("h-[32px] gap-1.5 px-[8px] font-medium text-muted-foreground", pressed("comments") && "bg-row-selected text-foreground")}
            aria-label={summary.comments > 0 ? "Comments " + summary.comments : "Comments"}
            aria-pressed={pressed("comments")}
            onClick={() => toggleDetails("comments")}
          >
            <MessageSquareIcon />
            <span className="hidden @min-[820px]:inline">
              Comments{summary.comments > 0 && ` ${summary.comments}`}
            </span>
          </Button>
        </Tooltip>
        <Tooltip content={pressed("history") ? "Hide history" : "Show revision history"}>
          <Button
            variant="ghost"
            data-details-button="history"
            className={cn("h-[32px] gap-1.5 px-[8px] font-medium text-muted-foreground", pressed("history") && "bg-row-selected text-foreground")}
            aria-label="History"
            aria-pressed={pressed("history")}
            onClick={() => toggleDetails("history")}
          >
            <HistoryIcon />
            <span className="hidden @min-[820px]:inline">History</span>
          </Button>
        </Tooltip>
        <GistMoreMenu
          gist={summary}
          className="size-[30px] text-muted-foreground"
          leading={
            <>
              <DropdownMenuItem data-details-button="info" onSelect={() => toggleDetails("info")}>
                <InfoIcon /> Details &amp; info <MenuShortcut>Ctrl+Alt+B</MenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem disabled={refreshing} onSelect={() => void refresh()}>
                <RefreshCwIcon /> Reload from GitHub
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {/* Options for the current view, inline (a submenu closed itself when an option re-rendered the view). */}
              {view && (
                <>
                  {view.menu}
                  <DropdownMenuSeparator />
                </>
              )}
            </>
          }
        />
      </div>
    </header>
  );

  return (
    <div ref={rootRef} className="relative flex h-full min-h-0">
      {/* Hidden, never unmounted, while the details take its place. */}
      <div
        ref={readerRef}
        // Covered by the opaque details layer, inert and hidden from assistive tech.
        // (Not visibility:hidden: Chromium would reset its scroll position.)
        className="@container h-full min-w-0 flex-1"
        inert={replace || undefined}
        aria-hidden={replace || undefined}
        data-reader
      >
        {editing ? (
          <div className="flex h-full min-h-0 flex-col">
            {header()}
            <div className="min-h-0 w-full flex-1 px-[var(--reader-pad,28px)] pt-2">
              <GistEditor draftId={tab.draftId!} summary={summary} onExit={() => ws.attachDraft(tab.id, undefined, false)} active />
            </div>
          </div>
        ) : q.data ? (
          <GistViewer tab={tab} summary={summary} detail={q.data} header={header} active />
        ) : (
          <div className="flex h-full min-h-0 flex-col">
            {header()}
            <ReaderColumn>
              {q.isError ? (
                <ErrorState error={q.error} onRetry={() => q.refetch()} className="mt-6" />
              ) : (
                <div className="space-y-3 pt-5">
                  {Array.from({ length: 10 }).map((_, i) => (
                    <Skeleton key={i} className="h-3" style={{ width: `${30 + ((i * 37) % 60)}%` }} />
                  ))}
                </div>
              )}
            </ReaderColumn>
          </div>
        )}
      </div>
      {detailsOpen && <DetailsPanel tab={tab} summary={summary} title={title} mode={mode} space={space} onBack={closeDetails} backRef={backRef} />}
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
