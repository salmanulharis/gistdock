// The Library (v1.3): a calm, spacious home for every gist — sections and
// collections on the left; a roomy list (or cards) with excerpts and one-click
// Copy; typing searches titles, text and tags in place.
import * as React from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BookmarkIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  CopyIcon,
  FolderIcon,
  ListIcon,
  Loader2Icon,
  PencilLineIcon,
  PlusIcon,
  SearchIcon,
  SearchXIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  SquareArrowOutUpRightIcon,
  StarIcon,
  XIcon,
} from "lucide-react";
import { DEFAULT_FILTERS, displayTitle, excerptOf, primaryLanguage, type SortKey } from "@/lib/gist";
import { groupRows, rowKey, type ExplorerRow, type GroupKey } from "@/lib/explorer";
import { isDraftDirty } from "@/lib/draft";
import { COLLECTION_COLORS } from "@/lib/collectionColors";
import type { Collection, GistSummary } from "@/lib/types";
import { cn, formatDate, libraryDate, relativeTime } from "@/lib/utils";
import { useExplorerResults } from "@/hooks/useExplorerResults";
import { useCopy } from "@/hooks/useCopy";
import { useGists, useSync } from "@/hooks/queries";
import { useExplorer, type Scope } from "@/stores/explorer";
import { useSettings } from "@/stores/settings";
import { useWorkspace } from "@/stores/workspace";
import { useDrafts } from "@/stores/drafts";
import { useUi } from "@/stores/ui";
import { EmptyState, LangBadge } from "@/components/common";
import { RowCopyButton } from "@/components/CopyButton";
import { FilterChips, FilterPopover } from "@/components/FilterControls";
import { GistContextMenu } from "@/components/GistCard";
import { openModeFor } from "@/components/shell/Explorer";
import { SyncFooter, useIndexStats } from "@/components/shell/Chrome";
import { IndexNotice, SearchResults, SearchStatus, SearchToggles, useSearchData, WithinSwitch, type SearchResultsHandle, type SearchState } from "@/components/search/SearchCore";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/menu";
import { Kbd, Popover, PopoverContent, PopoverTrigger, Skeleton, Tooltip } from "@/components/ui/misc";

const SECTIONS: { scope: Scope; label: string; icon: React.ElementType; title: string }[] = [
  { scope: "mine", label: "All gists", icon: ListIcon, title: "All your gists" },
  { scope: "starred", label: "Starred", icon: StarIcon, title: "Gists you starred on GitHub" },
  { scope: "favorites", label: "Favorites", icon: BookmarkIcon, title: "Bookmarked on this PC (Ctrl+D)" },
  { scope: "recent", label: "Recently viewed", icon: ClockIcon, title: "Gists you opened recently" },
  { scope: "copied", label: "Most copied", icon: CopyIcon, title: "Gists you copy most often" },
];

export const SORTS: { key: SortKey; label: string }[] = [
  { key: "updated", label: "Recently updated" },
  { key: "created", label: "Recently created" },
  { key: "alpha", label: "Title (A–Z)" },
  { key: "accessed", label: "Recently opened" },
  { key: "copied", label: "Most copied" },
];

const GROUPS: { key: GroupKey; label: string }[] = [
  { key: "none", label: "No grouping" },
  { key: "date", label: "Date updated" },
  { key: "language", label: "Type" },
  { key: "visibility", label: "Visibility" },
  { key: "collection", label: "Collection" },
];

function navCls(on: boolean) {
  return cn(
    "flex h-9 w-full shrink-0 items-center gap-2.5 rounded-md px-2.5 text-left text-[14px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
    on && "bg-selection font-medium hover:bg-selection",
  );
}

/** Unsaved drafts: reopen a kept draft, or switch to its tab. */
function DraftsNav() {
  const drafts = useDrafts((s) => s.drafts);
  const tabs = useWorkspace((s) => s.tabs);
  const { data: gists } = useGists();
  const list = Object.values(drafts).filter((d) => isDraftDirty(d) || d.savedRevision > 0);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className={cn(navCls(false), "data-[state=open]:bg-accent")} title="Edits kept on this PC that aren't on GitHub yet">
          <PencilLineIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">Unsaved drafts</span>
          {list.length > 0 && <span className="text-[12.5px] text-warning tabular-nums">{list.length}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent side="right" align="start" className="w-80 p-1">
        <div className="px-2.5 py-2 text-[12.5px] text-muted-foreground">
          {list.length ? "Kept on this PC, not on GitHub yet. Click to continue." : "No unsaved drafts. Edits you keep while closing a tab appear here."}
        </div>
        {list.map((d) => {
          const g = gists?.find((x) => x.id === d.gistId);
          const label = d.description.trim() || (g ? displayTitle(g) : d.files.find((f) => !f.deleted)?.filename) || "Untitled draft";
          const open = tabs.find((t) => t.draftId === d.id);
          return (
            <button
              key={d.id}
              onClick={() => (open ? useWorkspace.getState().activate(open.id) : useWorkspace.getState().openDraft(d.id, d.gistId))}
              className="flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
            >
              <span className="w-full truncate text-[13.5px]">{label}</span>
              <span className="text-[12px] text-muted-foreground">
                {d.kind === "new" ? "New gist" : "Edit"} · {d.savedAt ? `saved locally ${relativeTime(d.savedAt)}` : "not saved locally yet"}
                {open ? " · open in a tab" : ""}
              </span>
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}

function LibraryNav({ searching, collections, onRecent }: { searching: boolean; collections: Collection[]; onRecent: (q: string) => void }) {
  const scope = useExplorer((s) => s.scope);
  const recent = useExplorer((s) => s.recentSearches);
  const { data: all } = useGists();
  const ex = useExplorer.getState();
  const counts = React.useMemo(() => {
    const c: Partial<Record<Scope, number>> = { mine: 0, starred: 0, favorites: 0 };
    for (const g of all ?? []) {
      if (g.isMine) c.mine!++;
      if (g.isStarred) c.starred!++;
      if (g.favorite) c.favorites!++;
    }
    return c;
  }, [all]);
  return (
    <nav aria-label="Library sections" className="flex h-full w-[240px] shrink-0 flex-col border-r">
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3.5 pt-5 pb-2">
        <Button variant="outline" className="mb-4 h-[34px] w-full shrink-0" onClick={() => useWorkspace.getState().openNew()}>
          <PlusIcon /> New gist
        </Button>
        {SECTIONS.map((s) => (
          <button key={s.scope} className={navCls(scope === s.scope)} aria-current={scope === s.scope ? "page" : undefined} title={s.title} onClick={() => ex.setScope(s.scope)}>
            <s.icon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{s.label}</span>
            {counts[s.scope] !== undefined && <span className="text-[12.5px] font-normal text-muted-foreground tabular-nums">{counts[s.scope]}</span>}
          </button>
        ))}
        <DraftsNav />
        {searching && recent.length > 0 ? (
          <>
            <div className="px-2.5 pt-5 pb-1.5 text-[12.5px] font-semibold text-muted-foreground">Recent searches</div>
            {recent.slice(0, 8).map((q) => (
              <button key={q} className={cn(navCls(false), "text-muted-foreground hover:text-foreground")} onClick={() => onRecent(q)} title={`Search for “${q}”`}>
                <SearchIcon className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{q}</span>
              </button>
            ))}
          </>
        ) : (
          <>
            <div className="flex items-center justify-between pt-5 pr-1 pb-1.5 pl-2.5 text-[12.5px] font-semibold text-muted-foreground">
              Collections
              <span className="flex items-center">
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
              </span>
            </div>
            {collections.length === 0 && <p className="px-2.5 pb-2 text-[12.5px] leading-relaxed text-muted-foreground">Group gists locally. Collections never change your gists on GitHub.</p>}
            {collections.map((c) => {
              const key = `collection:${c.id}` as Scope;
              const color = COLLECTION_COLORS[c.color] ?? COLLECTION_COLORS.blue;
              const Icon = c.smartFilter ? SparklesIcon : FolderIcon;
              return (
                <button key={c.id} className={navCls(scope === key)} aria-current={scope === key ? "page" : undefined} onClick={() => ex.setScope(key)}>
                  <Icon className="size-4 shrink-0" style={{ color }} />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  {!c.smartFilter && <span className="text-[12.5px] font-normal text-muted-foreground tabular-nums">{c.gistCount}</span>}
                </button>
              );
            })}
          </>
        )}
      </div>
      <div className="shrink-0 px-2 pb-1.5">
        <SyncFooter />
      </div>
    </nav>
  );
}

/** Layout, density, excerpts, extensions and columns. */
function ViewMenu() {
  const s = useSettings((x) => x.settings);
  const update = useSettings((x) => x.update);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-[34px] gap-1.5 px-3 font-normal data-[state=open]:bg-accent" aria-label="View options">
          <SlidersHorizontalIcon className="text-muted-foreground" /> View <ChevronDownIcon className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[272px]">
        <DropdownMenuLabel>Layout</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={s.libraryLayout} onValueChange={(v) => void update({ libraryLayout: v as "list" | "cards" })}>
          <DropdownMenuRadioItem value="list">List</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="cards">Cards</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuLabel>Rows</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={s.density} onValueChange={(v) => void update({ density: v as "comfortable" | "compact" })}>
          <DropdownMenuRadioItem value="comfortable" disabled={s.libraryLayout === "cards"}>
            Comfortable <span className="ml-auto text-[12px] text-muted-foreground">2 lines</span>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="compact" disabled={s.libraryLayout === "cards"}>
            Compact <span className="ml-auto text-[12px] text-muted-foreground">1 line</span>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={s.libraryExcerpts} onSelect={(e) => e.preventDefault()} onCheckedChange={(v) => void update({ libraryExcerpts: !!v })}>
          Show excerpts
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={s.showExtensions} onSelect={(e) => e.preventDefault()} onCheckedChange={(v) => void update({ showExtensions: !!v })}>
          Show file extensions
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={s.libraryColumns}
          disabled={s.libraryLayout === "cards"}
          onSelect={(e) => e.preventDefault()}
          onCheckedChange={(v) => void update({ libraryColumns: !!v })}
        >
          Type and collection columns
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SortMenu() {
  const ss = useExplorer((s) => s.scopeState());
  const scope = useExplorer((s) => s.scope);
  const group = useExplorer((s) => s.libGroup);
  const ex = useExplorer.getState();
  const fixed = scope === "recent" || scope === "copied";
  const label = scope === "recent" ? "Recently viewed" : scope === "copied" ? "Most copied" : (SORTS.find((s) => s.key === ss.filters.sort)?.label ?? "Recently updated");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-[34px] gap-1.5 px-3 font-normal data-[state=open]:bg-accent" aria-label={`Sort: ${label}`}>
          <span className="text-muted-foreground">Sort:</span> {label}
          {ss.filters.sortDir === "asc" && !fixed && <ArrowUpIcon className="size-3.5 text-muted-foreground" />}
          <ChevronDownIcon className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel>Sort by</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={ss.filters.sort} onValueChange={(v) => ex.setFilters({ sort: v as SortKey, sortDir: "desc" })}>
          {SORTS.map((s) => (
            <DropdownMenuRadioItem key={s.key} value={s.key} disabled={fixed}>
              {s.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Group by</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={group} onValueChange={(v) => ex.setLibGroup(v as GroupKey)}>
          {GROUPS.map((g) => (
            <DropdownMenuRadioItem key={g.key} value={g.key}>
              {g.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function collectionText(g: GistSummary, names: Map<number, string>): string {
  const n = g.collectionIds.map((id) => names.get(id)).filter(Boolean) as string[];
  return n.length ? (n.length > 1 ? `${n[0]} +${n.length - 1}` : n[0]) : "";
}

function rowTip(g: GistSummary): string {
  const files = g.files.map((f) => f.filename);
  return `${files[0] ?? ""}${files.length > 1 ? ` +${files.length - 1} more` : ""} · ${primaryLanguage(g) ?? "Text"} · ${g.public ? "Public" : "Secret"} · updated ${formatDate(g.updatedAt)}`;
}

const LibraryRow = React.memo(function LibraryRow({
  gist,
  cursor,
  activeGist,
  compact,
  excerpts,
  columns,
  showCollection,
  showExt,
  collection,
  template,
}: {
  gist: GistSummary;
  cursor: boolean;
  activeGist: boolean;
  compact: boolean;
  excerpts: boolean;
  columns: boolean;
  showCollection: boolean;
  showExt: boolean;
  collection: string;
  template: string;
}) {
  const title = displayTitle(gist, showExt);
  const excerpt = excerpts && !compact ? excerptOf(gist) : null;
  const lang = primaryLanguage(gist);
  return (
    <GistContextMenu gist={gist}>
      <div
        role="option"
        id={`lib-${gist.id}`}
        aria-selected={cursor}
        data-gist-id={gist.id}
        onClick={(e) => {
          useExplorer.getState().setCursor(gist.id);
          useWorkspace.getState().openGist(gist.id, openModeFor(e));
        }}
        onAuxClick={(e) => e.button === 1 && useWorkspace.getState().openGist(gist.id, "background")}
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onDoubleClick={() => useWorkspace.getState().openGist(gist.id, "permanent")}
        className={cn(
          "group grid h-full cursor-default items-center gap-x-3.5 border-b pr-6 pl-7 hover:bg-accent/70",
          cursor && "bg-selection hover:bg-selection",
        )}
        style={{ gridTemplateColumns: template }}
      >
        <span className="flex justify-center">
          {gist.favorite ? (
            <BookmarkIcon className="size-3.5 fill-primary text-primary" aria-label="Bookmarked" />
          ) : gist.isStarred ? (
            <StarIcon className="size-3.5 fill-star text-star" aria-label="Starred" />
          ) : null}
        </span>
        <div className="min-w-0">
          <Tooltip content={rowTip(gist)} side="bottom">
            <div className={cn("truncate text-[14.5px] font-medium", activeGist && "text-primary")}>{title}</div>
          </Tooltip>
          {excerpt && <div className="mt-1 truncate text-[13px] text-muted-foreground">{excerpt}</div>}
        </div>
        {columns && (
          <span className="flex min-w-0 items-center gap-[7px] truncate text-[13px] text-muted-foreground">
            <LangBadge language={lang} />
            <span className="truncate">{lang ?? "Text"}</span>
          </span>
        )}
        {showCollection && <span className="truncate text-[13px] text-muted-foreground">{collection}</span>}
        <span className="truncate text-[13px] text-muted-foreground tabular-nums" title={`Updated ${formatDate(gist.updatedAt, true)}`}>
          {libraryDate(gist.updatedAt)}
        </span>
        <span className="flex justify-end">
          <RowCopyButton gist={gist} active={cursor} />
        </span>
      </div>
    </GistContextMenu>
  );
});

function LibraryList({
  rows,
  listRef,
  collapsedGroups,
  onToggleGroup,
  collections,
  onKeyDown,
}: {
  rows: ExplorerRow[];
  listRef: React.RefObject<HTMLDivElement | null>;
  collapsedGroups: Set<string>;
  onToggleGroup: (key: string) => void;
  collections: Collection[];
  onKeyDown: (e: React.KeyboardEvent) => void;
}) {
  const s = useSettings((x) => x.settings);
  const ss = useExplorer((x) => x.scopeState());
  const scope = useExplorer((x) => x.scope);
  const cursorId = useExplorer((x) => x.cursorId);
  const activeGistId = useWorkspace((x) => x.tabs.find((t) => t.id === x.activeId)?.gistId);
  const compact = s.density === "compact";
  const rowH = compact ? 42 : s.libraryExcerpts ? 64 : 50;
  const names = React.useMemo(() => new Map(collections.map((c) => [c.id, c.name])), [collections]);
  // The Collection column only appears once there is a collection to show.
  const showCollection = s.libraryColumns && collections.length > 0;
  const template = s.libraryColumns ? `24px minmax(0,1fr) 108px ${showCollection ? "120px " : ""}84px 92px` : "24px minmax(0,1fr) 84px 92px";
  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => listRef.current,
    estimateSize: (i) => (rows[i]?.type === "header" ? 40 : rowH),
    getItemKey: (i) => rowKey(rows[i]),
    overscan: 10,
  });
  React.useEffect(() => v.measure(), [rowH, v]);
  const fixed = scope === "recent" || scope === "copied";
  const sortBy = (key: SortKey) => {
    if (fixed) return;
    const ex = useExplorer.getState();
    if (ss.filters.sort === key) ex.setFilters({ sortDir: ss.filters.sortDir === "desc" ? "asc" : "desc" });
    else ex.setFilters({ sort: key, sortDir: key === "alpha" ? "desc" : "desc" });
  };
  const SortIcon = ss.filters.sortDir === "desc" ? ArrowDownIcon : ArrowUpIcon;
  const sortHead = (key: SortKey, label: string) => (
    <button className="flex items-center gap-1 text-left outline-none hover:text-foreground focus-visible:text-foreground disabled:hover:text-muted-foreground" onClick={() => sortBy(key)} disabled={fixed}>
      {label} {!fixed && ss.filters.sort === key && <SortIcon className="size-3" aria-label={ss.filters.sortDir === "desc" ? "descending" : "ascending"} />}
    </button>
  );
  return (
    <>
      <div className="grid h-[34px] shrink-0 items-center gap-x-3.5 border-y pr-6 pl-7 text-[12.5px] text-muted-foreground" style={{ gridTemplateColumns: template }}>
        <span />
        {sortHead("alpha", "Title")}
        {s.libraryColumns && <span>Type</span>}
        {showCollection && <span>Collection</span>}
        {sortHead("updated", "Updated")}
        <span />
      </div>
      <div
        ref={listRef}
        role="listbox"
        aria-label="Gists"
        id="library-list"
        data-library-list
        tabIndex={0}
        aria-activedescendant={cursorId && rows.some((r) => r.type === "gist" && r.gist.id === cursorId) ? `lib-${cursorId}` : undefined}
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 overflow-y-auto outline-none focus-visible:ring-1 focus-visible:ring-ring/40 focus-visible:ring-inset"
      >
        <div style={{ height: v.getTotalSize(), position: "relative" }}>
          {v.getVirtualItems().map((it) => {
            const r = rows[it.index];
            return (
              <div key={it.key} style={{ position: "absolute", top: it.start, left: 0, right: 0, height: it.size }}>
                {r.type === "header" ? (
                  <div
                    role="presentation"
                    onClick={() => onToggleGroup(r.key)}
                    className="flex h-full cursor-default items-end gap-1.5 border-b pr-6 pb-2 pl-7 text-[12.5px] font-semibold text-muted-foreground hover:text-foreground"
                  >
                    {collapsedGroups.has(r.key) ? <ChevronRightIcon className="size-3.5" /> : <ChevronDownIcon className="size-3.5" />}
                    <span className="min-w-0 flex-1 truncate">{r.label}</span>
                    <span className="font-normal tabular-nums">{r.count}</span>
                  </div>
                ) : (
                  <LibraryRow
                    gist={r.gist}
                    cursor={r.gist.id === cursorId}
                    activeGist={r.gist.id === activeGistId}
                    compact={compact}
                    excerpts={s.libraryExcerpts}
                    columns={s.libraryColumns}
                    showCollection={showCollection}
                    showExt={s.showExtensions}
                    collection={collectionText(r.gist, names)}
                    template={template}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

const CARD_MIN = 290;
const CARD_GAP = 14;

function LibraryCards({ gists, collections, listRef }: { gists: GistSummary[]; collections: Collection[]; listRef: React.RefObject<HTMLDivElement | null> }) {
  const s = useSettings((x) => x.settings);
  const cursorId = useExplorer((x) => x.cursorId);
  const names = React.useMemo(() => new Map(collections.map((c) => [c.id, c.name])), [collections]);
  const [w, setW] = React.useState(900);
  React.useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, [listRef]);
  const inner = Math.max(0, w - 52);
  const cols = Math.max(1, Math.min(4, Math.floor((inner + CARD_GAP) / (CARD_MIN + CARD_GAP))));
  const cardH = s.libraryExcerpts ? 176 : 118;
  const rowCount = Math.ceil(gists.length / cols);
  const v = useVirtualizer({ count: rowCount, getScrollElement: () => listRef.current, estimateSize: () => cardH + CARD_GAP, overscan: 3 });
  React.useEffect(() => v.measure(), [cardH, cols, v]);
  return (
    <div ref={listRef} role="list" aria-label="Gists" id="library-list" data-library-list className="min-h-0 flex-1 overflow-y-auto border-t pt-[18px] pr-6 pb-6 pl-7">
      <div style={{ height: v.getTotalSize(), position: "relative" }}>
        {v.getVirtualItems().map((row) => (
          <div key={row.key} className="absolute inset-x-0 grid" style={{ top: row.start, height: cardH, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: CARD_GAP }}>
            {gists.slice(row.index * cols, row.index * cols + cols).map((g) => {
              const title = displayTitle(g, s.showExtensions);
              const excerpt = s.libraryExcerpts ? excerptOf(g) : null;
              const col = collectionText(g, names);
              return (
                <GistContextMenu key={g.id} gist={g}>
                  <div
                    role="listitem"
                    data-gist-id={g.id}
                    onClick={(e) => {
                      useExplorer.getState().setCursor(g.id);
                      useWorkspace.getState().openGist(g.id, openModeFor(e));
                    }}
                    onAuxClick={(e) => e.button === 1 && useWorkspace.getState().openGist(g.id, "background")}
                    onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                    onDoubleClick={() => useWorkspace.getState().openGist(g.id, "permanent")}
                    className={cn(
                      "group flex min-h-0 cursor-default flex-col gap-2 rounded-lg bg-card px-4 pt-4 pb-3 shadow-[inset_0_0_0_1px_var(--border)] transition-shadow hover:shadow-[inset_0_0_0_1px_var(--input),0_2px_8px_rgb(0_0_0/0.06)]",
                      cursorId === g.id && "shadow-[inset_0_0_0_1.5px_var(--primary)] hover:shadow-[inset_0_0_0_1.5px_var(--primary)]",
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      <LangBadge language={primaryLanguage(g)} className="mt-0.5" />
                      <button
                        type="button"
                        className="line-clamp-2 min-w-0 flex-1 text-left text-[14.5px] leading-[1.35] font-semibold break-words outline-none focus-visible:underline"
                        title={rowTip(g)}
                        onClick={(e) => {
                          e.stopPropagation();
                          useExplorer.getState().setCursor(g.id);
                          useWorkspace.getState().openGist(g.id, openModeFor(e));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && e.ctrlKey) {
                            e.preventDefault();
                            (e.currentTarget.closest("[role=listitem]")?.querySelector("[data-row-copy]") as HTMLElement | null)?.click();
                          }
                        }}
                      >
                        {title}
                      </button>
                      {g.favorite ? (
                        <BookmarkIcon className="mt-[3px] size-3.5 shrink-0 fill-primary text-primary" aria-label="Bookmarked" />
                      ) : g.isStarred ? (
                        <StarIcon className="mt-[3px] size-3.5 shrink-0 fill-star text-star" aria-label="Starred" />
                      ) : null}
                    </div>
                    {excerpt && <p className="line-clamp-3 text-[13px] leading-normal text-muted-foreground">{excerpt}</p>}
                    <div className="mt-auto flex items-center gap-2 text-[12.5px] text-muted-foreground">
                      {col && (
                        <>
                          <span className="min-w-0 truncate">{col}</span>
                          <span aria-hidden>·</span>
                        </>
                      )}
                      <span className="shrink-0" title={`Updated ${formatDate(g.updatedAt, true)}`}>
                        {libraryDate(g.updatedAt)}
                      </span>
                      <div className="flex-1" />
                      <RowCopyButton gist={g} asButton alwaysLabel className="h-7" />
                    </div>
                  </div>
                </GistContextMenu>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export function LibraryTab({ active = true }: { active?: boolean }) {
  // The Library has its own search: the sidebar's filter text never applies here.
  const { scope, scopeState: ss, scoped, results, isLoading, collections } = useExplorerResults({ withQuery: false });
  const settings = useSettings((s) => s.settings);
  const libSearch = useExplorer((s) => s.libSearch);
  const libGroup = useExplorer((s) => s.libGroup);
  const focusTick = useExplorer((s) => s.focusTick);
  const cursorId = useExplorer((s) => s.cursorId);
  const { data: all } = useGists();
  const { data: sync } = useSync();
  const { refetch: refetchIndex } = useIndexStats();
  const { copy } = useCopy();
  const ex = useExplorer.getState();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const searchRef = React.useRef<SearchResultsHandle>(null);
  const [q, setQ] = React.useState(ss.libQuery);
  React.useEffect(() => {
    if (document.activeElement !== inputRef.current || !ss.libQuery) setQ(ss.libQuery);
  }, [ss.libQuery, scope]);
  React.useEffect(() => {
    if (active && useExplorer.getState().consumeFocus("library")) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [focusTick, active]);
  // Type to search: printable keys pressed while nothing else has focus go to
  // the search field (without showing a focus ring on every visit).
  React.useEffect(() => {
    if (!active) return;
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || !/\S/.test(e.key)) return;
      const t = e.target as HTMLElement | null;
      if (t && t !== document.body && !t.closest("[data-library]")) return;
      if (t?.closest("input, textarea, [role=listbox], [role=list], [role=menu], [role=dialog]")) return;
      inputRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [active]);

  const query = ss.libQuery;
  const searching = query.trim().length > 0;
  const scopeLabel = scope.startsWith("collection:")
    ? (collections.find((c) => `collection:${c.id}` === scope)?.name ?? "Collection")
    : (SECTIONS.find((s) => s.scope === scope)?.label ?? "All gists");

  // ---- search mode (typing searches titles, text and tags in place)
  const [scrollTop, setScrollTop] = React.useState(0);
  const st: SearchState = {
    query,
    filters: ss.filters,
    matchCase: libSearch.matchCase,
    wholeWord: libSearch.wholeWord,
    within: libSearch.within,
    collapsed: libSearch.collapsed,
    scrollTop,
  };
  const setSt = React.useCallback((p: Partial<SearchState>) => {
    const e = useExplorer.getState();
    if (p.query !== undefined) e.patchScope({ libQuery: p.query });
    if (p.filters) {
      // Never the sidebar's filter text: the Library search has its own.
      const { query: _ignored, ...rest } = p.filters;
      e.setFilters(rest);
    }
    const { matchCase, wholeWord, within, collapsed } = p;
    const lp = Object.fromEntries(Object.entries({ matchCase, wholeWord, within, collapsed }).filter(([, v]) => v !== undefined));
    if (Object.keys(lp).length) e.patchLibSearch(lp);
    if (p.scrollTop !== undefined) setScrollTop(p.scrollTop);
  }, []);
  const searchData = useSearchData(st, scoped);

  // ---- browse mode
  const [collapsedGroups, setCollapsedGroups] = React.useState<Set<string>>(new Set());
  const rows = React.useMemo(() => groupRows(results, libGroup, collapsedGroups, collections), [results, libGroup, collapsedGroups, collections]);
  const gistRows = React.useMemo(() => rows.filter((r): r is Extract<ExplorerRow, { type: "gist" }> => r.type === "gist"), [rows]);
  const restoreScroll = React.useRef(true);
  React.useLayoutEffect(() => {
    const el = listRef.current;
    if (el && restoreScroll.current) el.scrollTop = useExplorer.getState().scopeState().scrollTop ?? 0;
  }, [scope, settings.libraryLayout, searching]);
  React.useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout>;
    const h = () => {
      clearTimeout(t);
      t = setTimeout(() => useExplorer.getState().patchScope({ scrollTop: el.scrollTop }), 300);
    };
    el.addEventListener("scroll", h);
    return () => {
      el.removeEventListener("scroll", h);
      clearTimeout(t);
    };
  }, [scope, settings.libraryLayout, searching]);

  const moveCursor = (delta: number) => {
    if (!gistRows.length) return;
    const i = gistRows.findIndex((r) => r.gist.id === cursorId);
    const n = i < 0 ? (delta > 0 ? 0 : gistRows.length - 1) : Math.min(gistRows.length - 1, Math.max(0, i + delta));
    const id = gistRows[n].gist.id;
    ex.setCursor(id);
    requestAnimationFrame(() => document.getElementById(`lib-${id}`)?.scrollIntoView({ block: "nearest" }));
  };
  const target = () => gistRows.find((r) => r.gist.id === cursorId)?.gist ?? gistRows[0]?.gist;
  /** v1.0 list keys: Enter open · Ctrl+Enter copy · Shift+Enter Markdown · Alt+Enter new tab. */
  const listKey = (e: React.KeyboardEvent, inInput: boolean) => {
    if (searching) return searchRef.current?.onKey(e, inInput);
    const g = target();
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
    } else if (e.key === "PageDown" && !inInput) {
      e.preventDefault();
      moveCursor(8);
    } else if (e.key === "PageUp" && !inInput) {
      e.preventDefault();
      moveCursor(-8);
    } else if (e.key === "Enter" && g && (!inInput || e.ctrlKey || e.shiftKey || e.altKey)) {
      e.preventDefault();
      if (e.ctrlKey) void copy(g.id, "auto", null, { toast: true });
      else if (e.shiftKey) void copy(g.id, g.files.length > 1 ? "markdown_all" : "markdown", null, { toast: true });
      else if (e.altKey) useWorkspace.getState().openGist(g.id, "permanent");
      else useWorkspace.getState().openGist(g.id, "preview");
    } else if (!inInput && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && /\S/.test(e.key)) {
      inputRef.current?.focus(); // type to search
    }
  };

  const setQuery = (val: string) => {
    setQ(val);
    ex.patchScope({ libQuery: val });
  };
  // Resets the shared filters; keeps sort (a preference) and the sidebar's own filter text.
  const resetFilters = () => ex.setFilters({ ...DEFAULT_FILTERS, query: ex.scopeState().filters.query, sort: ss.filters.sort, sortDir: ss.filters.sortDir });
  const openInNewTab = () => {
    useWorkspace.getState().openSearch(query, {
      newTab: true,
      state: { filters: { ...ss.filters, query: "" }, matchCase: libSearch.matchCase, wholeWord: libSearch.wholeWord, within: libSearch.within },
    });
    ex.addRecentSearch(query);
  };

  const mine = React.useMemo(() => (all ?? []).filter((g) => g.isMine), [all]);
  const subtitle =
    scope === "mine"
      ? `${mine.length.toLocaleString()} gists · ${(all ?? []).filter((g) => g.isStarred).length} starred · ${mine.filter((g) => g.public).length} public`
      : `${scoped.length.toLocaleString()} gist${scoped.length === 1 ? "" : "s"}`;
  const firstSync = isLoading || (!scoped.length && sync?.status.state === "syncing");
  const filtered = results.length !== scoped.length;

  return (
    <div className="flex h-full min-h-0" data-library>
      <LibraryNav searching={searching} collections={collections} onRecent={setQuery} />
      <main className="flex min-w-0 flex-1 flex-col" aria-label={`${scopeLabel} — Library`}>
        <header className={cn("flex shrink-0 flex-col gap-4 pt-6 pr-6 pb-4 pl-7", searching && "gap-3 border-b pb-3.5")}>
          {!searching && (
            <div className="flex items-baseline gap-2.5">
              <h1 className="text-[22px] font-semibold tracking-[-0.01em]">{scopeLabel}</h1>
              <span className="text-[14px] text-muted-foreground">{subtitle}</span>
              {scope.startsWith("collection:") && (
                <Button variant="ghost" size="sm" className="ml-1 h-6 text-muted-foreground" onClick={() => ex.setScope("mine")}>
                  <XIcon /> All gists
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label
              className={cn(
                "flex h-9 w-[min(440px,100%)] items-center gap-2 rounded-md bg-background pr-1.5 pl-[11px] text-muted-foreground shadow-[inset_0_0_0_1px_var(--input)] focus-within:shadow-[inset_0_0_0_1px_var(--primary),0_0_0_3px_var(--selection)]",
              )}
            >
              <SearchIcon className="size-4 shrink-0" aria-hidden />
              <input
                ref={inputRef}
                value={q}
                spellCheck={false}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && q) {
                    e.preventDefault();
                    e.stopPropagation();
                    setQuery("");
                    return;
                  }
                  listKey(e, true);
                }}
                placeholder={scope === "mine" ? "Search titles, text and tags" : `Search ${scopeLabel.toLowerCase()}`}
                aria-label="Search the library"
                aria-controls={searching ? "search-results" : "library-list"}
                className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground"
              />
              {searching && searchData.fetching && <Loader2Icon className="size-3.5 shrink-0 animate-spin" />}
              {searching ? (
                <>
                  <SearchToggles st={st} setSt={setSt} />
                  <Tooltip content="Clear search" shortcut="Escape">
                    <Button variant="ghost" size="icon-xs" aria-label="Clear search" className="text-muted-foreground" onClick={() => (setQuery(""), inputRef.current?.focus())}>
                      <XIcon />
                    </Button>
                  </Tooltip>
                </>
              ) : (
                <span aria-hidden className="pr-1">
                  <Kbd keys={settings.shortcuts.search ?? "Ctrl+F"} className="h-4 border-0 bg-transparent px-0.5 shadow-[inset_0_0_0_1px_var(--border)]" />
                </span>
              )}
            </label>
            {searching ? (
              <>
                <Tooltip content="Open this search in its own tab (keeps it while you browse)">
                  <Button variant="outline" className="h-[34px] px-3 font-normal" onClick={openInNewTab}>
                    <SquareArrowOutUpRightIcon className="text-muted-foreground" /> Open in new tab
                  </Button>
                </Tooltip>
                <WithinSwitch value={st.within} onChange={(within) => setSt({ within })} />
                <FilterPopover
                  filters={ss.filters}
                  onChange={(p) => ex.setFilters(p)}
                  onReset={() => resetFilters()}
                  gists={scoped}
                  collections={collections}
                />
                <div className="flex-1" />
                <SearchStatus data={searchData} within={st.within} />
              </>
            ) : (
              <>
                <SortMenu />
                <FilterPopover
                  filters={ss.filters}
                  onChange={(p) => ex.setFilters(p)}
                  onReset={() => resetFilters()}
                  gists={scoped}
                  collections={collections}
                />
                <div className="flex-1" />
                <ViewMenu />
              </>
            )}
          </div>
          <FilterChips filters={ss.filters} onChange={(p) => ex.setFilters(p)} collections={collections} />
        </header>

        {searching ? (
          <>
            <IndexNotice
              onCached={() => {
                refetchIndex();
                searchData.refetch();
              }}
            />
            <SearchResults
              ref={searchRef}
              st={st}
              setSt={setSt}
              data={searchData}
              restoreKey={scope}
              empty={null}
              noMatches={<EmptyState icon={SearchXIcon} title="No matches" description={`Nothing in ${scopeLabel.toLowerCase()} matches. Try different words or fewer filters.`} />}
            />
          </>
        ) : firstSync ? (
          <div className="space-y-4 border-t px-7 py-5">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-3.5" style={{ width: `${40 + ((i * 23) % 40)}%` }} />
                <Skeleton className="h-3" style={{ width: `${55 + ((i * 17) % 30)}%` }} />
              </div>
            ))}
          </div>
        ) : results.length === 0 ? (
          <div className="flex-1 border-t">
            <EmptyState
              icon={scope === "favorites" ? BookmarkIcon : SearchXIcon}
              title={scoped.length === 0 ? "Nothing here yet" : "No gists match the filters"}
              description={
                scoped.length === 0
                  ? scope === "favorites"
                    ? "Bookmark gists you reuse (Ctrl+D) to keep them here."
                    : scope === "copied"
                      ? "Gists you copy appear here, most copied first."
                      : scope === "recent"
                        ? "Gists you open appear here."
                        : "Create a gist or add some to this collection."
                  : "Change or reset the filters."
              }
            />
          </div>
        ) : settings.libraryLayout === "cards" ? (
          <LibraryCards gists={results} collections={collections} listRef={listRef} />
        ) : (
          <LibraryList
            rows={rows}
            listRef={listRef}
            collapsedGroups={collapsedGroups}
            onToggleGroup={(k) =>
              setCollapsedGroups((s) => {
                const n = new Set(s);
                if (n.has(k)) n.delete(k);
                else n.add(k);
                return n;
              })
            }
            collections={collections}
            onKeyDown={(e) => listKey(e, false)}
          />
        )}

        <footer className="flex h-9 shrink-0 items-center gap-4 border-t px-7 text-[12px] whitespace-nowrap text-muted-foreground">
          <span className="min-w-0 truncate">
            {searching ? (
              <>
                <Kbd keys="Enter" /> opens at the line · <Kbd keys="Alt+Enter" /> new tab · <Kbd keys="Ctrl+Enter" /> copies
              </>
            ) : (
              <>
                Click opens · <Kbd keys="Ctrl" /> click opens in the background · <Kbd keys="Ctrl+Enter" /> copies the selected gist
              </>
            )}
          </span>
          <div className="flex-1" />
          {!searching && (
            <span aria-live="polite">
              Showing {results.length.toLocaleString()} of {scoped.length.toLocaleString()}
              {filtered ? " (filtered)" : ""}
            </span>
          )}
        </footer>
      </main>
    </div>
  );
}
