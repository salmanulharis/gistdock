import * as React from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDownWideNarrowIcon,
  BookmarkIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileClockIcon,
  FilterIcon,
  FolderIcon,
  GlobeIcon,
  LibraryBigIcon,
  Loader2Icon,
  PlusIcon,
  SearchXIcon,
  SettingsIcon,
  SparklesIcon,
  StarIcon,
  XIcon,
} from "lucide-react";
import { displayTitle, gistTitle, primaryLanguage, type SortKey } from "@/lib/gist";
import { groupRows, rowKey, type ExplorerRow, type GroupKey } from "@/lib/explorer";
import type { GistSummary } from "@/lib/types";
import { cn, libraryDate, relativeTime, formatDate } from "@/lib/utils";
import { useExplorerResults } from "@/hooks/useExplorerResults";
import { useCopy } from "@/hooks/useCopy";
import { useGists, useSync } from "@/hooks/queries";
import { useExplorer, type Scope } from "@/stores/explorer";
import { useSettings } from "@/stores/settings";
import { useWorkspace } from "@/stores/workspace";
import { useUi } from "@/stores/ui";
import { useDrafts } from "@/stores/drafts";
import { COLLECTION_COLORS } from "@/lib/collectionColors";
import { LangBadge } from "../common";
import { CompactCopyButton } from "../CopyButton";
import { GistContextMenu } from "../GistCard";
import { FilterChips, FilterPopover } from "../FilterControls";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  MenuShortcut,
} from "../ui/menu";
import { Kbd, Popover, PopoverContent, PopoverTrigger, Skeleton, Tooltip } from "../ui/misc";
import { isDraftDirty } from "@/lib/draft";

const SCOPES: { scope: Scope; label: string; title: string }[] = [
  { scope: "mine", label: "All", title: "All your gists" },
  { scope: "starred", label: "Starred", title: "Gists you starred on GitHub" },
  { scope: "favorites", label: "Favorites", title: "Bookmarked on this PC (Ctrl+D)" },
  { scope: "recent", label: "Recent", title: "Recently viewed" },
];

/** Closes the quick library (if open) and returns focus to the reader. */
export function closeQuickLibrary() {
  if (!useUi.getState().explorerOverlay) return;
  useUi.getState().setExplorerOverlay(false);
  requestAnimationFrame(() => {
    const panel = document.getElementById("tab-panel");
    const target = panel?.querySelector<HTMLElement>(".cm-content, [data-reader-scroll], [tabindex='0']");
    (target ?? panel)?.focus({ preventScroll: true });
  });
}

const SORTS: { key: SortKey; label: string }[] = [
  { key: "updated", label: "Recently updated" },
  { key: "created", label: "Recently created" },
  { key: "alpha", label: "Alphabetical" },
  { key: "accessed", label: "Recently accessed" },
  { key: "copied", label: "Most copied" },
];

const GROUPS: { key: GroupKey; label: string }[] = [
  { key: "none", label: "No grouping" },
  { key: "date", label: "Date updated" },
  { key: "language", label: "Language" },
  { key: "visibility", label: "Visibility" },
  { key: "collection", label: "Collection" },
];

/** How a click should open a gist. */
export function openModeFor(e: { ctrlKey?: boolean; metaKey?: boolean; button?: number; altKey?: boolean }) {
  if (e.button === 1 || e.ctrlKey || e.metaKey) return "background" as const;
  if (e.altKey) return "permanent" as const;
  return "preview" as const;
}

const ExplorerItem = React.memo(function ExplorerItem({
  gist,
  active,
  cursor,
  hitText,
  showExt,
  collection,
}: {
  gist: GistSummary;
  active: boolean;
  cursor: boolean;
  hitText?: string;
  showExt: boolean;
  collection?: string;
}) {
  const title = displayTitle(gist, showExt);
  const files = gist.files.length;
  const tip = `${gist.files[0]?.filename ?? ""}${files > 1 ? ` +${files - 1} more` : ""} · ${gist.public ? "Public" : "Secret"} · updated ${relativeTime(gist.updatedAt)}`;
  return (
    <GistContextMenu gist={gist}>
      <div
        role="option"
        id={`ex-${gist.id}`}
        aria-selected={active}
        data-gist-id={gist.id}
        onClick={(e) => {
          useExplorer.getState().setCursor(gist.id);
          useWorkspace.getState().openGist(gist.id, openModeFor(e));
        }}
        onAuxClick={(e) => {
          if (e.button === 1) useWorkspace.getState().openGist(gist.id, "background");
        }}
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onDoubleClick={() => useWorkspace.getState().openGist(gist.id, "permanent")}
        className={cn(
          "group relative mx-1.5 flex cursor-default items-start gap-2.5 rounded-md py-[9px] pr-10 pl-3",
          active ? "bg-selection" : "hover:bg-accent",
          cursor && "ring-1 ring-ring/70 ring-inset",
        )}
        title={tip}
      >
        <LangBadge language={primaryLanguage(gist)} className="mt-[2px]" />
        <div className="min-w-0 flex-1">
          <div className={cn("line-clamp-2 text-[13.5px] leading-[1.4] font-medium break-words")}>{title}</div>
          {hitText ? (
            <div className="mt-0.5 truncate font-mono text-[12px] text-primary">{hitText}</div>
          ) : (
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] text-muted-foreground">
              <span className="shrink-0" title={formatDate(gist.updatedAt, true)}>
                {libraryDate(gist.updatedAt)}
              </span>
              {collection && (
                <>
                  <span aria-hidden>·</span>
                  <span className="min-w-0 truncate">{collection}</span>
                </>
              )}
              {gist.isStarred && <StarIcon className="size-3 shrink-0 fill-star text-star" aria-label="Starred" />}
              {gist.favorite && <BookmarkIcon className="size-3 shrink-0 fill-primary text-primary" aria-label="Bookmarked" />}
              {gist.public && <GlobeIcon className="size-3 shrink-0" aria-label="Public" />}
            </div>
          )}
        </div>
        {/* One-click copy appears on hover / selection. */}
        <CompactCopyButton
          gist={gist}
          className={cn("absolute top-2 right-2 size-7 opacity-0 group-hover:opacity-100", (active || cursor) && "opacity-100")}
        />
      </div>
    </GistContextMenu>
  );
});

function DraftsMenu() {
  const drafts = useDrafts((s) => s.drafts);
  const tabs = useWorkspace((s) => s.tabs);
  const { data: gists } = useGists();
  const orphan = Object.values(drafts).filter((d) => (isDraftDirty(d) || d.savedRevision > 0) && !tabs.some((t) => t.draftId === d.id));
  if (!orphan.length) return null;
  const reopen = (id: string, gistId: string | null) => useWorkspace.getState().openDraft(id, gistId);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className="mx-2 flex h-7 items-center gap-2 rounded-[5px] px-2 text-[12.5px] text-warning outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
          <FileClockIcon className="size-3.5" /> Unsaved drafts ({orphan.length})
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-72 p-1">
        <div className="px-2 py-1.5 text-[12px] text-muted-foreground">Kept on this PC, not on GitHub yet. Click to reopen.</div>
        {orphan.map((d) => {
          const g = gists?.find((x) => x.id === d.gistId);
          const label = d.description.trim() || (g ? gistTitle(g) : d.files.find((f) => !f.deleted)?.filename) || "Untitled draft";
          return (
            <button key={d.id} onClick={() => reopen(d.id, d.gistId)} className="flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left hover:bg-accent">
              <span className="w-full truncate text-[13px]">{label}</span>
              <span className="text-[12px] text-muted-foreground">
                {d.kind === "new" ? "New gist" : "Edit"} · {d.savedAt ? `saved locally ${relativeTime(d.savedAt)}` : "not saved locally yet"}
              </span>
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}

/** Section header used for list groups and the Collections section. */
function GroupHeader({
  label,
  count,
  collapsed,
  onToggle,
  children,
}: {
  label: React.ReactNode;
  count?: number;
  collapsed: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="group/gh mx-2 flex h-full items-center gap-1.5 pr-2 pl-1.5 text-[12px] font-semibold text-muted-foreground">
      <button
        onClick={onToggle}
        aria-expanded={!collapsed}
        className="flex min-w-0 flex-1 items-center gap-1.5 self-stretch text-left outline-none hover:text-foreground focus-visible:text-foreground"
      >
        {collapsed ? <ChevronRightIcon className="size-[13px] shrink-0" /> : <ChevronDownIcon className="size-[13px] shrink-0" />}
        <span className="truncate">{label}</span>
      </button>
      {children}
      {count !== undefined && <span className="font-medium tabular-nums">{count.toLocaleString()}</span>}
    </div>
  );
}

/**
 * The quick library: Ctrl+B slides it over the reader ("overlay"), or it stays
 * beside readers when "Keep library docked" is on ("docked"). Two-line rows
 * with wrapping titles; the full Library is one click away.
 */
export function Explorer({ variant = "overlay" }: { variant?: "overlay" | "docked" }) {
  const { scope, scopeState: ss, scoped, results, hits, isLoading, contentFetching, collections } = useExplorerResults();
  const ex = useExplorer.getState();
  const showExt = useSettings((s) => s.settings.showExtensions);
  const colNames = React.useMemo(() => new Map(collections.map((c) => [c.id, c.name])), [collections]);
  const collectionsOpen = useExplorer((s) => s.collectionsOpen);
  const cursorId = useExplorer((s) => s.cursorId);
  const focusTick = useExplorer((s) => s.focusTick);
  const activeGistId = useWorkspace((s) => s.tabs.find((t) => t.id === s.activeId)?.gistId);
  const { data: all } = useGists();
  const { data: sync } = useSync();
  const { copy } = useCopy();
  const rowH = 32;
  const listRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [q, setQ] = React.useState(ss.filters.query);
  React.useEffect(() => setQ(ss.filters.query), [ss.filters.query, scope]);
  React.useEffect(() => {
    if (useExplorer.getState().consumeFocus("panel")) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [focusTick]);

  const counts = React.useMemo(() => {
    let mine = 0;
    let starred = 0;
    for (const g of all ?? []) {
      if (g.isMine) mine++;
      if (g.isStarred) starred++;
    }
    return { mine, starred } as Partial<Record<Scope, number>>;
  }, [all]);

  const collapsed = React.useMemo(() => new Set(ss.collapsed), [ss.collapsed]);
  const rows = React.useMemo(() => groupRows(results, ss.group, collapsed, collections), [results, ss.group, collapsed, collections]);
  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => listRef.current,
    estimateSize: (i) => (rows[i]?.type === "header" ? 32 : 58),
    getItemKey: (i) => rowKey(rows[i]),
    measureElement: (el) => el.getBoundingClientRect().height,
    overscan: 10,
  });
  React.useEffect(() => v.measure(), [hits, showExt, v]);

  // Restore per-scope scroll position when switching scopes.
  React.useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = useExplorer.getState().scopeState().scrollTop ?? 0;
  }, [scope]);
  const scrollTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const onScroll = () => {
    clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      if (listRef.current) useExplorer.getState().patchScope({ scrollTop: listRef.current.scrollTop });
    }, 300);
  };

  const gistRows = React.useMemo(() => rows.filter((r): r is Extract<ExplorerRow, { type: "gist" }> => r.type === "gist"), [rows]);
  const cursorGist = gistRows.find((r) => r.gist.id === cursorId)?.gist;
  const targetGist = () => cursorGist ?? gistRows[0]?.gist;

  const moveCursor = (delta: number) => {
    if (!gistRows.length) return;
    const i = gistRows.findIndex((r) => r.gist.id === cursorId);
    const n = i < 0 ? (delta > 0 ? 0 : gistRows.length - 1) : Math.min(gistRows.length - 1, Math.max(0, i + delta));
    const id = gistRows[n].gist.id;
    ex.setCursor(id);
    const idx = rows.findIndex((r) => r.type === "gist" && r.gist.id === id);
    if (idx >= 0) v.scrollToIndex(idx, { align: "auto" });
  };

  /** Shared list keys (unchanged from v1.0): Enter open · Ctrl+Enter copy · Shift+Enter Markdown · Alt+Enter new tab. */
  const listKey = (e: React.KeyboardEvent, inInput: boolean) => {
    const g = targetGist();
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (inInput) listRef.current?.focus();
      moveCursor(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveCursor(-1);
    } else if (e.key === "Home" && !inInput) {
      e.preventDefault();
      moveCursor(-1e9);
    } else if (e.key === "End" && !inInput) {
      e.preventDefault();
      moveCursor(1e9);
    } else if (e.key === "Enter" && g) {
      e.preventDefault();
      if (e.ctrlKey) void copy(g.id, "auto", null, { toast: true });
      else if (e.shiftKey) void copy(g.id, g.files.length > 1 ? "markdown_all" : "markdown", null, { toast: true });
      else if (e.altKey) useWorkspace.getState().openGist(g.id, "permanent");
      else if (inInput) void copy(g.id, "auto", null, { toast: true }); // v1.0 behavior: Enter in the filter box copies
      else useWorkspace.getState().openGist(g.id, "preview");
    } else if (e.key === "Escape" && inInput && q) {
      e.preventDefault();
      e.stopPropagation();
      setQ("");
      ex.setFilters({ query: "" });
    } else if (e.key === "Escape" && variant === "overlay") {
      e.preventDefault();
      e.stopPropagation();
      closeQuickLibrary();
    } else if (!inInput && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && /\S/.test(e.key)) {
      // Type-to-filter.
      inputRef.current?.focus();
    }
  };

  const firstSync = isLoading || (!scoped.length && sync?.status.state === "syncing");
  const sortLabel = SORTS.find((s) => s.key === ss.filters.sort)?.label;
  const activeCollection = scope.startsWith("collection:") ? collections.find((c) => `collection:${c.id}` === scope) : undefined;
  const filtered = results.length !== scoped.length;

  return (
    <nav className="flex h-full min-h-0 flex-col bg-background" aria-label="Gist explorer" data-variant={variant}>
      <div className="flex shrink-0 flex-col gap-2 px-3.5 pt-3.5 pb-2">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold">{variant === "overlay" ? "Quick library" : "Library"}</span>
          {variant === "overlay" && (
            <span className="text-[12px] text-muted-foreground">
              <Kbd keys="Escape" className="h-4 border-0 bg-transparent px-0.5 shadow-[inset_0_0_0_1px_var(--border)]" /> back to reading
            </span>
          )}
          <div className="flex-1" />
          <Tooltip content="Open the full Library" shortcut={useSettings.getState().settings.shortcuts.toggleView ?? "Ctrl+Shift+L"}>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 px-2 text-[12.5px] text-muted-foreground"
              onClick={() => {
                useUi.getState().setExplorerOverlay(false);
                useWorkspace.getState().openLibrary();
              }}
            >
              <LibraryBigIcon className="size-3.5" /> Open Library
            </Button>
          </Tooltip>
          {variant === "overlay" && (
            <Tooltip content="Close" shortcut="Escape">
              <Button variant="ghost" size="icon-xs" aria-label="Close quick library" className="text-muted-foreground" onClick={closeQuickLibrary}>
                <XIcon />
              </Button>
            </Tooltip>
          )}
        </div>
        {/* scope switcher */}
        <div className="flex rounded-md bg-accent p-0.5" role="tablist" aria-label="Explorer scope">
          {SCOPES.map((s) => {
            const on = scope === s.scope;
            return (
              <Tooltip key={s.scope} content={s.title}>
                <button
                  role="tab"
                  aria-selected={on}
                  onClick={() => ex.setScope(s.scope)}
                  className={cn(
                    "flex h-6 min-w-0 flex-1 items-center justify-center gap-1 rounded-[5px] px-1.5 text-[12.5px] whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                    on && "bg-background font-medium text-foreground shadow-[0_0_0_1px_var(--border)]",
                  )}
                >
                  {s.label}
                  {counts[s.scope] !== undefined && <span className={cn("tabular-nums", on ? "text-muted-foreground" : "opacity-80")}>{counts[s.scope]}</span>}
                </button>
              </Tooltip>
            );
          })}
        </div>
        {activeCollection && (
          <div className="flex h-7 items-center gap-2 rounded-md bg-selection pr-1 pl-2 text-[13px] font-medium">
            <FolderIcon className="size-3.5 shrink-0" style={{ color: COLLECTION_COLORS[activeCollection.color] ?? COLLECTION_COLORS.blue }} />
            <span className="min-w-0 flex-1 truncate">{activeCollection.name}</span>
            <Tooltip content="Back to all gists">
              <Button variant="ghost" size="icon-xs" aria-label="Leave collection" onClick={() => ex.setScope("mine")}>
                <XIcon />
              </Button>
            </Tooltip>
          </div>
        )}

        {/* filter field with inline filter and sort/group controls */}
        <div className="flex h-8 items-center gap-1.5 rounded-md bg-background pr-1 pl-2.5 text-muted-foreground shadow-[inset_0_0_0_1px_var(--input)] focus-within:shadow-[inset_0_0_0_1px_var(--primary)]">
          <FilterIcon className="size-[15px] shrink-0" aria-hidden />
          <input
            ref={inputRef}
            value={q}
            spellCheck={false}
            onChange={(e) => {
              const val = e.target.value;
              setQ(val);
              // Applied immediately so Enter / Ctrl+Enter always act on the
              // list the user sees (content search is debounced separately).
              ex.setFilters({ query: val });
            }}
            onKeyDown={(e) => listKey(e, true)}
            placeholder={`Search ${scoped.length.toLocaleString()} gists`}
            aria-label="Filter gists"
            aria-controls="explorer-list"
            className="h-full min-w-0 flex-1 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground"
          />
          {contentFetching && <Loader2Icon className="size-3.5 shrink-0 animate-spin" />}
          {q && (
            <button
              aria-label="Clear filter"
              onClick={() => {
                setQ("");
                ex.setFilters({ query: "" });
                inputRef.current?.focus();
              }}
              className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <XIcon className="size-3.5" />
            </button>
          )}
          <FilterPopover
            inline
            filters={ss.filters}
            onChange={(p) => ex.setFilters(p)}
            onReset={() => ex.setFilters({ ...useExplorer.getState().scopeState().filters, visibility: "all", starredOnly: false, languages: [], tags: [], collections: [], minFiles: null, updated: "any", created: "any" })}
            gists={scoped}
            collections={collections}
          />
          <DropdownMenu>
            <Tooltip content={`Sort & group · ${sortLabel}`}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-xs" aria-label="Sort and group" className="text-muted-foreground">
                  <ArrowDownWideNarrowIcon />
                </Button>
              </DropdownMenuTrigger>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Sort by</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={ss.filters.sort} onValueChange={(val) => ex.setFilters({ sort: val as SortKey, sortDir: "desc" })}>
                {SORTS.map((s) => (
                  <DropdownMenuRadioItem key={s.key} value={s.key} disabled={scope === "recent"}>
                    {s.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Group by</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={ss.group} onValueChange={(val) => ex.patchScope({ group: val as GroupKey, collapsed: [] })}>
                {GROUPS.map((g) => (
                  <DropdownMenuRadioItem key={g.key} value={g.key}>
                    {g.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  useUi.getState().setExplorerOverlay(false);
                  useWorkspace.getState().openLibrary();
                }}
              >
                <LibraryBigIcon /> Open the Library (list / cards)
                <MenuShortcut>Ctrl+Shift+L</MenuShortcut>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <FilterChips filters={ss.filters} onChange={(p) => ex.setFilters(p)} collections={collections} />
        {filtered && (
          <div className="px-1 text-[12px] text-muted-foreground" aria-live="polite">
            {results.length.toLocaleString()} of {scoped.length.toLocaleString()} gists
          </div>
        )}
      </div>

      {/* list */}
      <div
        ref={listRef}
        id="explorer-list"
        role="listbox"
        aria-label="Gists"
        aria-activedescendant={cursorId ? `ex-${cursorId}` : undefined}
        tabIndex={0}
        onKeyDown={(e) => listKey(e, false)}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto pb-2 outline-none focus-visible:ring-1 focus-visible:ring-ring/40 focus-visible:ring-inset"
      >
        {firstSync ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 10 }).map((_, i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-[13px] text-muted-foreground">
            <SearchXIcon className="size-5" />
            {scoped.length === 0 ? (scope === "favorites" ? "Bookmark gists (Ctrl+D) to keep them here." : "Nothing here yet.") : "No gists match."}
          </div>
        ) : (
          <div style={{ height: v.getTotalSize(), position: "relative" }}>
            {v.getVirtualItems().map((it) => {
              const r = rows[it.index];
              const hit = r.type === "gist" ? hits.get(r.gist.id) : undefined;
              return (
                <div key={it.key} data-index={it.index} ref={v.measureElement} style={{ position: "absolute", top: 0, left: 0, right: 0, transform: `translateY(${it.start}px)` }}>
                  {r.type === "header" ? (
                    // Presentation only (a listbox may contain only options);
                    // groups also collapse from the keyboard via the list.
                    <div
                      role="presentation"
                      title={r.collapsed ? "Expand group" : "Collapse group"}
                      onClick={() => ex.patchScope({ collapsed: r.collapsed ? ss.collapsed.filter((k) => k !== r.key) : [...ss.collapsed, r.key] })}
                      className="mx-2 flex h-8 cursor-default items-center gap-1.5 pr-2 pl-1.5 text-[12px] font-semibold text-muted-foreground hover:text-foreground"
                    >
                      {r.collapsed ? <ChevronRightIcon className="size-[13px] shrink-0" /> : <ChevronDownIcon className="size-[13px] shrink-0" />}
                      <span className="min-w-0 flex-1 truncate">{r.label}</span>
                      <span className="font-medium tabular-nums">{r.count.toLocaleString()}</span>
                    </div>
                  ) : (
                    <ExplorerItem
                      gist={r.gist}
                      active={r.gist.id === activeGistId}
                      cursor={r.gist.id === cursorId}
                      hitText={hit?.text ? `${hit.filename}:${hit.line}  ${hit.text}` : undefined}
                      showExt={showExt}
                      collection={r.gist.collectionIds.map((id) => colNames.get(id)).filter(Boolean).join(", ") || undefined}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* collections */}
      <div className="max-h-[34%] shrink-0 overflow-y-auto border-t pt-1.5 pb-1">
        <div className="h-7">
          <GroupHeader label="Collections" collapsed={!collectionsOpen} onToggle={() => ex.setCollectionsOpen(!collectionsOpen)}>
            <Tooltip content="New collection">
              <Button variant="ghost" size="icon-xs" aria-label="New collection" className="text-muted-foreground" onClick={() => useUi.setState({ collectionDialog: { mode: "create" } })}>
                <PlusIcon />
              </Button>
            </Tooltip>
            <Tooltip content="Manage collections">
              <Button variant="ghost" size="icon-xs" aria-label="Manage collections" className="text-muted-foreground" onClick={() => useWorkspace.getState().openSingleton("collections")}>
                <SettingsIcon />
              </Button>
            </Tooltip>
          </GroupHeader>
        </div>
        {collectionsOpen && (
          <div>
            {collections.length === 0 && <p className="px-4 pt-1 pb-2 text-[12.5px] text-muted-foreground">Group snippets locally — collections never change your gists.</p>}
            {collections.map((c) => {
              const key = `collection:${c.id}` as Scope;
              const color = COLLECTION_COLORS[c.color] ?? COLLECTION_COLORS.blue;
              return (
                <button
                  key={c.id}
                  onClick={() => ex.setScope(key)}
                  aria-current={scope === key ? "true" : undefined}
                  className={cn(
                    "mx-2 flex h-[var(--ex-row)] w-[calc(100%-1rem)] items-center gap-[9px] rounded-[5px] pr-2 pl-2.5 text-[13.5px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [[data-density=compact]_&]:text-[13px]",
                    scope === key && "bg-selection font-medium hover:bg-selection",
                  )}
                  style={{ ["--ex-row" as string]: `${rowH}px` }}
                >
                  {c.smartFilter ? <SparklesIcon className="size-4 shrink-0" style={{ color }} /> : <FolderIcon className="size-4 shrink-0" style={{ color }} />}
                  <span className="min-w-0 flex-1 truncate text-left">{c.name}</span>
                  {!c.smartFilter && <span className="text-[12px] font-normal text-muted-foreground tabular-nums">{c.gistCount}</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <DraftsMenu />
      <div className="h-1.5 shrink-0" />
    </nav>
  );
}
