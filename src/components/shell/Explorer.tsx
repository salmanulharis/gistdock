import * as React from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  BookmarkIcon,
  FileClockIcon,
  FolderIcon,
  Loader2Icon,
  PlusIcon,
  SearchIcon,
  SearchXIcon,
  SettingsIcon,
  SparklesIcon,
  StarIcon,
  XIcon,
} from "lucide-react";
import { DEFAULT_FILTERS, displayTitle, gistTitle, parseQuery, primaryLanguage, type SortKey } from "@/lib/gist";
import { languageBadge } from "@/lib/languages";
import { groupRows, rowKey, showHitLine, type ExplorerRow, type GroupKey } from "@/lib/explorer";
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
import { CompactCopyButton } from "../CopyButton";
import { GistContextMenu } from "../GistCard";
import { FilterChips, FilterPopover } from "../FilterControls";
import { Button } from "../ui/button";
import { Kbd, Popover, PopoverContent, PopoverTrigger, Select, Skeleton, Tooltip } from "../ui/misc";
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

/**
 * A sidebar row (design B). Title (14/20 regular, up to 2 lines; 1 line in
 * Compact) with the date on the right. A 24 px Copy button replaces the date
 * on hover, on keyboard focus and on the open gist. One selected state (fill +
 * accent pill); keyboard focus is a 2 px ring, shown only while the list has
 * keyboard focus, so two rows never look selected.
 */
const ExplorerItem = React.memo(function ExplorerItem({
  gist,
  active,
  focused,
  hitText,
  showExt,
  compact,
  collection,
}: {
  gist: GistSummary;
  active: boolean;
  /** Keyboard focus (the list's active descendant, while the list is focused from the keyboard). */
  focused: boolean;
  hitText?: string;
  showExt: boolean;
  compact: boolean;
  collection?: string;
}) {
  const title = displayTitle(gist, showExt);
  const files = gist.files.length;
  const lang = primaryLanguage(gist);
  const badge = lang && !PLAIN_LANGS.has(lang) ? languageBadge(lang) : null;
  const showCopy = active || focused;
  const tip = [
    title,
    `${gist.files[0]?.filename ?? ""}${files > 1 ? ` +${files - 1} more` : ""} · ${lang ?? "Text"} · ${gist.public ? "Public" : "Secret"} · updated ${relativeTime(gist.updatedAt)}`,
    collection ? `Collection: ${collection}` : "",
    "Enter opens · Ctrl+Enter copies",
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <GistContextMenu gist={gist}>
      <div
        role="option"
        id={`ex-${gist.id}`}
        aria-selected={active}
        // The accessible name is the row's own text: the full title (clamping is visual only).
        aria-keyshortcuts="Control+Enter"
        aria-description="Enter opens. Control+Enter copies."
        data-gist-id={gist.id}
        data-focused={focused || undefined}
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
          "group relative mx-[8px] my-px flex cursor-default gap-[10px] rounded-[6px] py-[6px] pr-[8px] pl-[14px]",
          compact ? "items-center" : "items-start",
          active ? "bg-row-selected" : "hover:bg-row-hover",
          active && "before:absolute before:top-1/2 before:left-[3px] before:h-4 before:w-[3px] before:-translate-y-1/2 before:rounded-[2px] before:bg-primary",
          focused && "shadow-[inset_0_0_0_2px_var(--primary)]",
        )}
        title={tip}
      >
        <div className="min-w-0 flex-1">
          <div className={cn("text-[14px] leading-5 break-words", compact ? "truncate text-[13.5px]" : "line-clamp-2")}>
            {title}
            {gist.isStarred && <span className="sr-only">, starred</span>}
            {gist.favorite && <span className="sr-only">, bookmarked</span>}
          </div>
          {hitText && <div className="mt-0.5 truncate font-mono text-[12px] leading-4 text-primary">{hitText}</div>}
        </div>
        <span
          className={cn(
            "flex shrink-0 items-center gap-1.5 text-[12px] leading-5 whitespace-nowrap text-tertiary group-hover:hidden",
            showCopy && "hidden",
          )}
          aria-hidden
        >
          {badge && <span className="text-[10.5px] font-semibold tracking-[0.02em]">{badge}</span>}
          {gist.isStarred && <StarIcon className="size-3 shrink-0 fill-star text-star" />}
          {gist.favorite && <BookmarkIcon className="size-3 shrink-0 fill-primary text-primary" />}
          <span title={formatDate(gist.updatedAt, true)}>{libraryDate(gist.updatedAt)}</span>
        </span>
        {/* One-click copy (same byte-exact path as everywhere): replaces the date on hover, keyboard focus and the open gist. */}
        <CompactCopyButton
          gist={gist}
          className={cn("-my-[2px] hidden size-[24px] bg-chip text-foreground group-hover:inline-flex", showCopy && "inline-flex")}
        />
      </div>
    </GistContextMenu>
  );
});

/** Languages shown without a label in the sidebar: plain text needs no badge. */
const PLAIN_LANGS = new Set(["Text", "Plain Text", "Plain text", "TXT"]);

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

/**
 * The gist sidebar (design B). Docked beside readers by default, or over the
 * reader (Ctrl+B) when the window is too narrow ("overlay", the quick library).
 * Filter field with one Sort and filter button, scope text tabs, the list, and
 * one Collections row at the bottom. The full Library is the pinned first tab.
 */
export function Explorer({ variant = "overlay" }: { variant?: "overlay" | "docked" }) {
  const { scope, scopeState: ss, scoped, results, hits, isLoading, contentFetching, collections } = useExplorerResults();
  const ex = useExplorer.getState();
  const showExt = useSettings((s) => s.settings.showExtensions);
  const compact = useSettings((s) => s.settings.density) === "compact";
  const colNames = React.useMemo(() => new Map(collections.map((c) => [c.id, c.name])), [collections]);
  const collectionsOpen = useExplorer((s) => s.collectionsOpen);
  const cursorId = useExplorer((s) => s.cursorId);
  const focusTick = useExplorer((s) => s.focusTick);
  const activeGistId = useWorkspace((s) => s.tabs.find((t) => t.id === s.activeId)?.gistId);
  const { data: all } = useGists();
  const { data: sync } = useSync();
  const { copy } = useCopy();
  const listRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [q, setQ] = React.useState(ss.filters.query);
  // Keyboard focus ring only while the list is focused and driven from the keyboard.
  const [kbdFocus, setKbdFocus] = React.useState(false);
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
    let favorites = 0;
    for (const g of all ?? []) {
      if (g.isMine) mine++;
      if (g.isStarred) starred++;
      if (g.favorite) favorites++;
    }
    return { mine, starred, favorites: favorites || undefined } as Partial<Record<Scope, number>>;
  }, [all]);

  const query = parseQuery(ss.filters.query).text;
  const collapsed = React.useMemo(() => new Set(ss.collapsed), [ss.collapsed]);
  const rows = React.useMemo(() => groupRows(results, ss.group, collapsed, collections), [results, ss.group, collapsed, collections]);
  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => listRef.current,
    estimateSize: (i) => (rows[i]?.type === "header" ? 32 : compact ? 34 : 54),
    // Height-affecting state is part of the key, so a row that gains or loses
    // its match line remounts and is measured again (1.1 bug: rows overlapped
    // after filtering with content matches).
    getItemKey: (i) => {
      const r = rows[i];
      return r.type === "gist" ? `${rowKey(r)}:${hits.has(r.gist.id) ? 1 : 0}:${compact ? "c" : "n"}:${showExt ? 1 : 0}` : rowKey(r);
    },
    measureElement: (el) => el.getBoundingClientRect().height,
    overscan: 10,
  });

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
      setKbdFocus(true);
      if (inInput) listRef.current?.focus();
      moveCursor(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setKbdFocus(true);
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
  const activeCollection = scope.startsWith("collection:") ? collections.find((c) => `collection:${c.id}` === scope) : undefined;
  const filtered = results.length !== scoped.length;

  const sortControls = (
    <div className="grid grid-cols-2 gap-2 border-b pb-3">
      <div className="space-y-1">
        <div className="text-[12px] font-semibold text-muted-foreground">Sort by</div>
        <Select
          value={ss.filters.sort}
          onValueChange={(val) => ex.setFilters({ sort: val as SortKey, sortDir: "desc" })}
          options={SORTS.map((s) => ({ value: s.key, label: s.label }))}
          disabled={scope === "recent"}
          aria-label="Sort by"
          className="h-7 text-[12px]"
        />
      </div>
      <div className="space-y-1">
        <div className="text-[12px] font-semibold text-muted-foreground">Group by</div>
        <Select
          value={ss.group}
          onValueChange={(val) => ex.patchScope({ group: val as GroupKey, collapsed: [] })}
          options={GROUPS.map((g) => ({ value: g.key, label: g.label }))}
          aria-label="Group by"
          className="h-7 text-[12px]"
        />
      </div>
    </div>
  );

  return (
    <nav className="flex h-full min-h-0 flex-col bg-sidebar" aria-label="Gist explorer" data-variant={variant}>
      <div className="flex shrink-0 flex-col gap-[10px] px-[12px] pt-[12px] pb-[4px]">
        {variant === "overlay" && (
          <div className="flex items-center gap-2 pl-1">
            <span className="text-[13.5px] font-semibold">Quick library</span>
            <span className="text-[12px] text-muted-foreground">
              <Kbd keys="Escape" className="h-4 border-0 bg-transparent px-0.5 shadow-[inset_0_0_0_1px_var(--border)]" /> back to reading
            </span>
            <div className="flex-1" />
            <Tooltip content="Close" shortcut="Escape">
              <Button variant="ghost" size="icon-xs" aria-label="Close quick library" className="text-muted-foreground" onClick={closeQuickLibrary}>
                <XIcon />
              </Button>
            </Tooltip>
          </div>
        )}
        {/* filter field + one Sort and filter button */}
        <div className="flex items-center gap-1.5">
          <div className="flex h-[32px] min-w-0 flex-1 items-center gap-[8px] rounded-[6px] bg-chip pr-[4px] pl-[10px] text-muted-foreground focus-within:shadow-[inset_0_0_0_1px_var(--primary)]">
            <SearchIcon className="size-[15px] shrink-0" aria-hidden />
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
              placeholder={`Filter ${scoped.length.toLocaleString()} gists`}
              aria-label="Filter gists"
              aria-controls="explorer-list"
              className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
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
                className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <XIcon className="size-3.5" />
              </button>
            )}
          </div>
          <FilterPopover
            sliders
            before={sortControls}
            filters={ss.filters}
            onChange={(p) => ex.setFilters(p)}
            onReset={() => ex.setFilters({ ...useExplorer.getState().scopeState().filters, visibility: "all", starredOnly: false, languages: [], tags: [], collections: [], minFiles: null, updated: "any", created: "any" })}
            gists={scoped}
            collections={collections}
          />
        </div>
        {/* scope text tabs with counts */}
        <div className="flex gap-0.5" role="tablist" aria-label="Explorer scope">
          {SCOPES.map((s) => {
            const on = scope === s.scope;
            return (
              <button
                key={s.scope}
                role="tab"
                aria-selected={on}
                title={s.title}
                onClick={() => ex.setScope(s.scope)}
                className={cn(
                  "flex h-[28px] min-w-0 items-center gap-[5px] rounded-[6px] px-[10px] text-[13px] whitespace-nowrap text-muted-foreground outline-none hover:bg-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                  on && "bg-row-selected font-medium text-foreground hover:bg-row-selected",
                )}
              >
                {s.label}
                {counts[s.scope] !== undefined && <span className={cn("text-[12px] font-normal tabular-nums", on ? "text-muted-foreground" : "text-tertiary")}>{counts[s.scope]}</span>}
              </button>
            );
          })}
        </div>
        {activeCollection && (
          <div className="flex h-7 items-center gap-2 rounded-md bg-row-selected pr-1 pl-2 text-[13px] font-medium">
            <FolderIcon className="size-3.5 shrink-0" style={{ color: COLLECTION_COLORS[activeCollection.color] ?? COLLECTION_COLORS.blue }} />
            <span className="min-w-0 flex-1 truncate">{activeCollection.name}</span>
            <Tooltip content="Back to all gists">
              <Button variant="ghost" size="icon-xs" aria-label="Leave collection" onClick={() => ex.setScope("mine")}>
                <XIcon />
              </Button>
            </Tooltip>
          </div>
        )}
        <FilterChips filters={ss.filters} onChange={(p) => ex.setFilters(p)} collections={collections} />
        {filtered && (
          <div className="flex items-baseline gap-2 px-1 text-[12px] text-muted-foreground">
            <span aria-live="polite">
              {results.length.toLocaleString()} of {scoped.length.toLocaleString()} gists
            </span>
            {/* One click shows everything again; sort and grouping (preferences) stay. */}
            <button
              onClick={() => {
                setQ("");
                ex.setFilters({ ...DEFAULT_FILTERS, sort: ss.filters.sort, sortDir: ss.filters.sortDir });
              }}
              className="rounded text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              Clear filters
            </button>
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
        onKeyUp={(e) => e.key === "Tab" && setKbdFocus(true)}
        onFocus={(e) => {
          // Focus from the keyboard (Tab, or arrows from the filter box) shows the ring; a click does not.
          if (e.target === e.currentTarget && e.currentTarget.matches(":focus-visible")) setKbdFocus(true);
        }}
        onBlur={() => setKbdFocus(false)}
        onPointerDown={() => setKbdFocus(false)}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto pt-1 pb-2 outline-none"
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
              const title = r.type === "gist" ? displayTitle(r.gist, showExt) : "";
              return (
                <div key={it.key} data-index={it.index} ref={v.measureElement} style={{ position: "absolute", top: 0, left: 0, right: 0, transform: `translateY(${it.start}px)` }}>
                  {r.type === "header" ? (
                    // Presentation only (a listbox may contain only options);
                    // groups also collapse from the keyboard via the list.
                    <div
                      role="presentation"
                      title={r.collapsed ? "Expand group" : "Collapse group"}
                      onClick={() => ex.patchScope({ collapsed: r.collapsed ? ss.collapsed.filter((k) => k !== r.key) : [...ss.collapsed, r.key] })}
                      className="flex h-[32px] cursor-default items-end gap-1.5 pr-[16px] pb-[4px] pl-[22px] text-[12px] leading-4 font-semibold text-tertiary hover:text-foreground"
                    >
                      <span className="min-w-0 flex-1 truncate">{r.label}</span>
                      <span className="font-normal tabular-nums">{r.collapsed ? `${r.count.toLocaleString()} hidden` : r.count.toLocaleString()}</span>
                    </div>
                  ) : (
                    <ExplorerItem
                      gist={r.gist}
                      active={r.gist.id === activeGistId}
                      focused={kbdFocus && r.gist.id === cursorId}
                      hitText={hit?.text && showHitLine(title, query, hit.text) ? `${hit.filename}:${hit.line}  ${hit.text.trim()}` : undefined}
                      showExt={showExt}
                      compact={compact}
                      collection={r.gist.collectionIds.map((id) => colNames.get(id)).filter(Boolean).join(", ") || undefined}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* one Collections row; expands upwards when there are collections */}
      {collectionsOpen && collections.length > 0 && (
        <div className="max-h-[34%] shrink-0 overflow-y-auto pt-1" aria-label="Collections" role="group">
          {collections.map((c) => {
            const key = `collection:${c.id}` as Scope;
            const color = COLLECTION_COLORS[c.color] ?? COLLECTION_COLORS.blue;
            return (
              <button
                key={c.id}
                onClick={() => ex.setScope(key)}
                aria-current={scope === key ? "true" : undefined}
                className={cn(
                  "mx-[8px] flex h-[32px] w-[calc(100%-16px)] items-center gap-[9px] rounded-[6px] pr-[8px] pl-[14px] text-[13.5px] outline-none hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring",
                  scope === key && "bg-row-selected font-medium hover:bg-row-selected",
                )}
              >
                {c.smartFilter ? <SparklesIcon className="size-4 shrink-0" style={{ color }} /> : <FolderIcon className="size-4 shrink-0" style={{ color }} />}
                <span className="min-w-0 flex-1 truncate text-left">{c.name}</span>
                {!c.smartFilter && <span className={cn("text-[12px] font-normal tabular-nums", scope === key ? "text-muted-foreground" : "text-tertiary")}>{c.gistCount}</span>}
              </button>
            );
          })}
        </div>
      )}
      <DraftsMenu />
      <div className="flex h-[40px] shrink-0 items-center gap-1 pr-[8px] pl-[8px]">
        <button
          onClick={() => (collections.length ? ex.setCollectionsOpen(!collectionsOpen) : useWorkspace.getState().openSingleton("collections"))}
          aria-expanded={collections.length ? collectionsOpen : undefined}
          title={collections.length ? (collectionsOpen ? "Hide collections" : "Show collections") : "Collections: group gists locally (never changes your gists)"}
          className="flex h-[32px] min-w-0 flex-1 items-center gap-[8px] rounded-[6px] px-[12px] text-[13px] text-muted-foreground outline-none hover:bg-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <FolderIcon className="size-[15px] shrink-0" />
          <span className="truncate">Collections</span>
          {collections.length > 0 && <span className="text-[12px] text-tertiary tabular-nums">{collections.length}</span>}
        </button>
        {collections.length > 0 && (
          <Tooltip content="Manage collections">
            <Button variant="ghost" size="icon-sm" aria-label="Manage collections" className="text-muted-foreground" onClick={() => useWorkspace.getState().openSingleton("collections")}>
              <SettingsIcon />
            </Button>
          </Tooltip>
        )}
        <Tooltip content="New collection">
          <Button variant="ghost" size="icon-sm" aria-label="New collection" className="text-muted-foreground" onClick={() => useUi.setState({ collectionDialog: { mode: "create" } })}>
            <PlusIcon />
          </Button>
        </Tooltip>
      </div>
    </nav>
  );
}
