// Full search, shared by Search tabs and the Library's built-in search (v1.3).
// One implementation: results grouped by gist with matching lines, exact
// highlighting, keyboard navigation, folding, jump-to-line, the index-coverage
// notice and a resizable, hideable preview.
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CaseSensitiveIcon, ChevronDownIcon, ChevronRightIcon, InfoIcon, Loader2Icon, PanelRightCloseIcon, PanelRightOpenIcon, WholeWordIcon } from "lucide-react";
import { api } from "@/lib/ipc";
import { activeFilterCount, applyFilters, displayTitle, parseQuery, primaryLanguage, type Filters, type ParsedQuery } from "@/lib/gist";
import { isMarkdownFile, isPlainTextFile } from "@/lib/languages";
import type { ContentHit, GistSummary } from "@/lib/types";
import { cn, shortTime } from "@/lib/utils";
import { reportError, useCollections, useGistDetail, useSync, useSyncNow } from "@/hooks/queries";
import { useCopy } from "@/hooks/useCopy";
import { useExplorer } from "@/stores/explorer";
import { useSettings } from "@/stores/settings";
import { useWorkspace } from "@/stores/workspace";
import { LangBadge, Splitter } from "@/components/common";
import { CompactCopyButton, CopyButton } from "@/components/CopyButton";
import { GistContextMenu } from "@/components/GistCard";
import { openModeFor } from "@/components/shell/Explorer";
import { useIndexStats } from "@/components/shell/Chrome";
import { Segmented } from "@/components/workspace/GistViewer";
import { Button } from "@/components/ui/button";
import { Kbd, Skeleton, Tooltip } from "@/components/ui/misc";

export type Within = "all" | "titles" | "contents";

export interface SearchState {
  query: string;
  filters: Filters;
  matchCase: boolean;
  wholeWord: boolean;
  within: Within;
  collapsed: string[];
  scrollTop: number;
}

export type ResultRow = { type: "gist"; gist: GistSummary; hits: ContentHit[]; collapsed: boolean } | { type: "hit"; gist: GistSummary; hit: ContentHit };

export interface SearchData {
  pq: ParsedQuery;
  results: { gist: GistSummary; hits: ContentHit[] }[];
  totalHits: number;
  searching: boolean;
  fetching: boolean;
  refetch: () => void;
}

/** Runs the search: metadata filters immediately, content search debounced (stale hits never mixed in). */
export function useSearchData(st: SearchState, pool: GistSummary[] | undefined): SearchData {
  const { data: collections } = useCollections();
  const pq = React.useMemo(() => parseQuery(st.query), [st.query]);
  const [contentText, setContentText] = React.useState(pq.text);
  React.useEffect(() => {
    const t = setTimeout(() => setContentText(pq.text), 180);
    return () => clearTimeout(t);
  }, [pq.text]);
  const content = useQuery({
    queryKey: ["contentSearchFull", contentText, st.matchCase, st.wholeWord],
    queryFn: () => api.searchContent(contentText, { maxPerGist: 20, matchCase: st.matchCase, wholeWord: st.wholeWord }),
    enabled: contentText.length >= 3 && st.within !== "titles",
    staleTime: 15_000,
    placeholderData: (p) => p,
  });
  const hitsByGist = React.useMemo(() => {
    const m = new Map<string, ContentHit[]>();
    if (st.within !== "titles" && pq.text.length >= 3 && contentText === pq.text && !content.isPlaceholderData)
      for (const h of content.data ?? []) {
        const arr = m.get(h.gistId) ?? [];
        if (h.line !== null && h.line !== undefined) arr.push(h);
        m.set(h.gistId, arr);
      }
    return m;
  }, [content.data, pq.text, contentText, content.isPlaceholderData, st.within]);
  const colNames = React.useMemo(() => new Map((collections ?? []).map((c) => [c.id, c.name])), [collections]);
  const results = React.useMemo(() => {
    if (!st.query.trim() && !activeFilterCount(st.filters)) return [] as { gist: GistSummary; hits: ContentHit[] }[];
    const contentIds = new Set([...hitsByGist.entries()].filter(([, v]) => v.length || !(st.matchCase || st.wholeWord)).map(([k]) => k));
    let matched = applyFilters(pool ?? [], { ...st.filters, query: st.query }, contentIds, colNames, Date.now(), collections ?? []);
    if (st.within === "contents" && pq.text) matched = matched.filter((g) => (hitsByGist.get(g.id)?.length ?? 0) > 0);
    return matched
      .map((g) => ({ gist: g, hits: hitsByGist.get(g.id) ?? [] }))
      .sort((a, b) => b.hits.length - a.hits.length || Date.parse(b.gist.updatedAt) - Date.parse(a.gist.updatedAt));
  }, [pool, st.filters, st.query, st.matchCase, st.wholeWord, hitsByGist, colNames, collections, st.within, pq.text]);
  const totalHits = results.reduce((a, r) => a + r.hits.length, 0);
  return {
    pq,
    results,
    totalHits,
    searching: !!st.query.trim() || activeFilterCount(st.filters) > 0,
    fetching: content.isFetching,
    refetch: () => void content.refetch(),
  };
}

/** Highlights all case-insensitive occurrences of `q` in `text`. */
export function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  let i = 0;
  let k = 0;
  while (needle && i < text.length) {
    const j = lower.indexOf(needle, i);
    if (j < 0) break;
    if (j > i) parts.push(text.slice(i, j));
    parts.push(
      <mark key={k++} className="rounded-sm bg-amber-300/60 text-inherit dark:bg-amber-400/35">
        {text.slice(j, j + needle.length)}
      </mark>,
    );
    i = j + needle.length;
  }
  parts.push(text.slice(i));
  return <>{parts}</>;
}

/** Highlights the exact match range reported by the backend (character based). */
function HitText({ hit }: { hit: ContentHit }) {
  const text = hit.text ?? "";
  const chars = [...text];
  const start = Math.max(0, (hit.column ?? 0) - (hit.textOffset ?? 0));
  const len = hit.length ?? 0;
  return (
    <>
      {chars.slice(0, start).join("")}
      <mark className="rounded-sm bg-amber-300/70 text-inherit dark:bg-amber-400/40">{chars.slice(start, start + len).join("")}</mark>
      {chars.slice(start + len).join("")}
    </>
  );
}

/** Match case / Whole word toggles, placed inside a search field. */
export function SearchToggles({ st, setSt }: { st: Pick<SearchState, "matchCase" | "wholeWord">; setSt: (p: Partial<SearchState>) => void }) {
  return (
    <>
      <Tooltip content="Match case (file contents)">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Match case"
          aria-pressed={st.matchCase}
          onClick={() => setSt({ matchCase: !st.matchCase })}
          className={cn("w-7 text-muted-foreground", st.matchCase && "bg-selection text-foreground")}
        >
          <CaseSensitiveIcon className="size-4" />
        </Button>
      </Tooltip>
      <Tooltip content="Whole word (file contents)">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Whole word"
          aria-pressed={st.wholeWord}
          onClick={() => setSt({ wholeWord: !st.wholeWord })}
          className={cn("w-7 text-muted-foreground", st.wholeWord && "bg-selection text-foreground")}
        >
          <WholeWordIcon className="size-4" />
        </Button>
      </Tooltip>
    </>
  );
}

export function WithinSwitch({ value, onChange }: { value: Within; onChange: (w: Within) => void }) {
  return (
    <Segmented
      label="Search in"
      value={value}
      onChange={onChange}
      options={[
        { key: "all", label: "All", title: "Titles, filenames, tags and file contents" },
        { key: "titles", label: "Titles", title: "Descriptions, filenames, languages and tags only" },
        { key: "contents", label: "Contents", title: "Only gists whose file contents match" },
      ]}
    />
  );
}

/** "17 lines in 6 gists · 104 of 104 indexed" */
export function SearchStatus({ data, within }: { data: SearchData; within: Within }) {
  const { data: index } = useIndexStats();
  const { results, totalHits, pq, searching } = data;
  return (
    <span className="text-[13px] whitespace-nowrap text-muted-foreground" aria-live="polite">
      {searching ? (
        <>
          {totalHits > 0 && `${totalHits.toLocaleString()} line${totalHits === 1 ? "" : "s"} in `}
          {results.length.toLocaleString()} gist{results.length === 1 ? "" : "s"}
          {pq.text.length > 0 && pq.text.length < 3 && within !== "titles" && " · type 3+ characters to search contents"}
        </>
      ) : (
        "Search runs locally on this PC"
      )}
      {index && ` · ${index.indexed.toLocaleString()} of ${index.gists.toLocaleString()} indexed`}
    </span>
  );
}

/** Notice shown when some contents aren't cached/indexed yet. */
export function IndexNotice({ onCached }: { onCached: () => void }) {
  const { data: index, refetch } = useIndexStats();
  const { data: sync } = useSync();
  const syncNow = useSyncNow();
  const [caching, setCaching] = React.useState(false);
  if (!index || !(index.pending > 0 || index.unindexableFiles > 0)) return null;
  const cacheNow = async () => {
    setCaching(true);
    try {
      await api.cacheAllContents();
      refetch();
      onCached();
    } catch (e) {
      reportError(e, "Caching stopped");
    } finally {
      setCaching(false);
    }
  };
  return (
    <div className="flex shrink-0 items-center gap-2 border-b bg-warning/8 px-7 py-1.5 text-[12.5px]" role="status">
      <InfoIcon className="size-3.5 shrink-0 text-warning" />
      <span className="min-w-0 flex-1">
        Contents indexed for {index.indexed.toLocaleString()} of {index.gists.toLocaleString()} gists
        {index.pending > 0 && ` — ${index.pending.toLocaleString()} not cached yet`}
        {index.unindexableFiles > 0 && `; ${index.unindexableFiles} file(s) can't be indexed (too large, binary or incomplete)`}. Results may be incomplete.
      </span>
      {index.pending > 0 && (
        <Button size="sm" variant="outline" className="h-6" disabled={caching || sync?.status.state === "syncing" || syncNow.isPending} onClick={cacheNow}>
          {caching && <Loader2Icon className="animate-spin" />} Cache contents now
        </Button>
      )}
    </div>
  );
}

function useWindowWidth() {
  const [w, setW] = React.useState(window.innerWidth);
  React.useEffect(() => {
    const h = () => setW(window.innerWidth);
    window.addEventListener("resize", h);
    return () => window.removeEventListener("resize", h);
  }, []);
  return w;
}

/** The preview pane shows on windows at least this wide (and can be hidden). */
export const PREVIEW_MIN_WINDOW = 1280;

/** Read-only preview of the selected result: the file around the matching line. */
function ResultPreview({ row, onOpen, width }: { row: ResultRow; onOpen: () => void; width: number }) {
  const gist = row.gist;
  const showExt = useSettings((s) => s.settings.showExtensions);
  const update = useSettings((s) => s.update);
  const hit = row.type === "hit" ? row.hit : row.hits[0];
  const q = useGistDetail(gist);
  const filename = hit?.filename ?? gist.files[0]?.filename;
  const file = q.data?.files.find((f) => f.filename === filename) ?? q.data?.files[0];
  const prose = !!file && (isMarkdownFile(file.filename, file.language) || isPlainTextFile(file.filename, file.language));
  const target = hit?.line ?? 1;
  const lines = React.useMemo(() => (file?.content ?? "").replace(/\r\n?/g, "\n").split("\n"), [file?.content]);
  const from = Math.max(0, target - 60);
  const to = Math.min(lines.length, target + 140);
  const scroller = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = scroller.current?.querySelector<HTMLElement>("[data-target]");
    if (el && scroller.current) scroller.current.scrollTop = Math.max(0, el.offsetTop - scroller.current.clientHeight / 3);
  }, [file, target]);
  const title = displayTitle(gist, showExt);
  return (
    <section aria-label="Preview" className="flex min-h-0 min-w-[320px] shrink-0 flex-col bg-code" style={{ width }}>
      <div className="flex h-[50px] shrink-0 items-center gap-2.5 border-b pr-2.5 pl-[18px]">
        <LangBadge language={primaryLanguage(gist)} />
        <span className="min-w-0 truncate text-[14px] font-semibold" title={gist.files.map((f) => f.filename).join(", ")}>
          {title}
        </span>
        {hit?.line ? <span className="shrink-0 text-[12.5px] whitespace-nowrap text-muted-foreground">line {hit.line}</span> : null}
        <div className="flex-1" />
        <CopyButton gist={gist} primary filename={file?.filename ?? filename ?? undefined} labelText="Copy" />
        <Button variant="outline" className="h-[30px]" onClick={onOpen}>
          Open
        </Button>
        <Tooltip content="Hide preview">
          <Button variant="ghost" size="icon-sm" aria-label="Hide preview" className="text-muted-foreground" onClick={() => void update({ searchPreview: false })}>
            <PanelRightCloseIcon />
          </Button>
        </Tooltip>
      </div>
      <div ref={scroller} className={cn("selectable min-h-0 flex-1 overflow-auto py-3", prose ? "text-[14px] leading-[23px]" : "font-mono text-[12.5px] leading-[21px]")}>
        {q.isLoading ? (
          <div className="space-y-2 px-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-3" style={{ width: `${30 + ((i * 37) % 60)}%` }} />
            ))}
          </div>
        ) : !file || file.content === null ? (
          <p className="px-[18px] font-sans text-[13px] text-muted-foreground">{file?.binary ? "Binary file." : "Content not available offline."}</p>
        ) : (
          <>
            <div className="px-[18px] pb-1.5 font-sans text-[12px] text-muted-foreground">{file.filename}</div>
            {lines.slice(from, to).map((t, i) => {
              const n = from + i + 1;
              const on = n === target && !!hit?.line;
              return (
                <div key={n} data-target={on ? "" : undefined} className={cn("flex", on && "bg-selection")}>
                  <span className="w-11 shrink-0 pr-4 text-right font-mono text-[12px] text-muted-foreground select-none">{n}</span>
                  <span className="min-w-0 flex-1 pr-[18px] break-words whitespace-pre-wrap">{t || " "}</span>
                </div>
              );
            })}
          </>
        )}
      </div>
      <div className="flex h-8 shrink-0 items-center gap-3.5 overflow-hidden border-t px-[18px] text-[12px] whitespace-nowrap text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Kbd keys="Up" /> <Kbd keys="Down" /> move
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd keys="Enter" /> open at line
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd keys="Alt+Enter" /> new tab
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd keys="Ctrl+Enter" /> copy
        </span>
      </div>
    </section>
  );
}

export interface SearchResultsHandle {
  /** Arrow keys, Enter, Ctrl/Shift/Alt+Enter and folding (from the search field or the list). */
  onKey: (e: React.KeyboardEvent, inInput: boolean) => void;
  focusList: () => void;
}

/** Result list (grouped by gist, with matching lines) and the preview pane. */
export const SearchResults = React.forwardRef<
  SearchResultsHandle,
  {
    st: SearchState;
    setSt: (p: Partial<SearchState>) => void;
    data: SearchData;
    /** Restores the list scroll when this key changes (tab id). */
    restoreKey: string;
    empty: React.ReactNode;
    noMatches: React.ReactNode;
  }
>(function SearchResults({ st, setSt, data, restoreKey, empty, noMatches }, ref) {
  const ws = useWorkspace.getState();
  const { copy } = useCopy();
  const showExt = useSettings((s) => s.settings.showExtensions);
  const previewOn = useSettings((s) => s.settings.searchPreview);
  const previewWidth = useSettings((s) => s.settings.searchPreviewWidth);
  const setLocal = useSettings((s) => s.setLocal);
  const update = useSettings((s) => s.update);
  const { data: collections } = useCollections();
  const colName = React.useMemo(() => new Map((collections ?? []).map((c) => [c.id, c.name])), [collections]);
  const winW = useWindowWidth();
  const listRef = React.useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = React.useState(0);
  const { results, pq, searching } = data;

  React.useEffect(() => setCursor(0), [st.query, st.within]);

  const collapsed = React.useMemo(() => new Set(st.collapsed), [st.collapsed]);
  const rows = React.useMemo(() => {
    const out: ResultRow[] = [];
    for (const r of results) {
      const c = collapsed.has(r.gist.id);
      out.push({ type: "gist", gist: r.gist, hits: r.hits, collapsed: c });
      if (!c) for (const hit of r.hits) out.push({ type: "hit", gist: r.gist, hit });
    }
    return out;
  }, [results, collapsed]);

  const v = useVirtualizer({ count: rows.length, getScrollElement: () => listRef.current, estimateSize: (i) => (rows[i]?.type === "gist" ? 44 : 30), overscan: 16 });
  React.useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = st.scrollTop ?? 0;
  }, [restoreKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const scrollTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);

  const open = (r: ResultRow, mode: "preview" | "permanent" | "background") => {
    if (r.type === "hit" && r.hit.filename && r.hit.line) {
      ws.openGist(r.gist.id, mode, { file: r.hit.filename, line: r.hit.line, column: r.hit.column ?? 0, length: r.hit.length ?? 0, query: pq.text });
    } else ws.openGist(r.gist.id, mode);
    useExplorer.getState().addRecentSearch(st.query);
  };
  const toggleFold = (id: string, fold: boolean) => setSt({ collapsed: fold ? [...st.collapsed.filter((x) => x !== id), id] : st.collapsed.filter((x) => x !== id) });

  const onKey = (e: React.KeyboardEvent, inInput: boolean) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!rows.length) return;
      const n = Math.max(0, Math.min(rows.length - 1, cursor + (e.key === "ArrowDown" ? 1 : -1)));
      setCursor(n);
      v.scrollToIndex(n, { align: "auto" });
      if (inInput && e.key === "ArrowDown") listRef.current?.focus();
    } else if (e.key === "Enter") {
      const r = rows[cursor] ?? rows[0];
      if (!r) return;
      e.preventDefault();
      if (e.ctrlKey) void copy(r.gist.id, "auto", null, { toast: true });
      else if (e.shiftKey) void copy(r.gist.id, r.gist.files.length > 1 ? "markdown_all" : "markdown", null, { toast: true });
      else open(r, e.altKey ? "permanent" : "preview");
    } else if (!inInput && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      const r = rows[cursor];
      if (r?.type === "gist") {
        e.preventDefault();
        toggleFold(r.gist.id, e.key === "ArrowLeft");
      }
    }
  };
  React.useImperativeHandle(ref, () => ({ onKey, focusList: () => listRef.current?.focus() }));

  const current = rows[cursor] ?? rows[0];
  const wide = winW >= PREVIEW_MIN_WINDOW;
  const showPreview = wide && previewOn && searching && !!current;
  const maxPreview = Math.max(360, Math.round(winW * 0.6));

  return (
    <div className="relative flex min-h-0 flex-1">
      <div
        ref={listRef}
        id="search-results"
        role="listbox"
        aria-label="Search results"
        aria-activedescendant={rows[cursor] ? `sr-${cursor}` : undefined}
        tabIndex={0}
        onKeyDown={(e) => onKey(e, false)}
        onScroll={() => {
          clearTimeout(scrollTimer.current);
          scrollTimer.current = setTimeout(() => listRef.current && setSt({ scrollTop: listRef.current.scrollTop }), 300);
        }}
        className="min-h-0 min-w-0 flex-1 overflow-y-auto px-3 py-2 outline-none"
      >
        {!searching ? (
          empty
        ) : rows.length === 0 ? (
          noMatches
        ) : (
          <div style={{ height: v.getTotalSize(), position: "relative" }}>
            {v.getVirtualItems().map((it) => {
              const r = rows[it.index];
              const isCursor = it.index === cursor;
              return (
                <div key={it.key} style={{ position: "absolute", top: it.start, left: 0, right: 0, height: it.size }}>
                  {r.type === "gist" ? (
                    <GistContextMenu gist={r.gist}>
                      <div
                        id={`sr-${it.index}`}
                        role="option"
                        aria-selected={isCursor}
                        data-gist-id={r.gist.id}
                        onClick={(e) => {
                          setCursor(it.index);
                          open(r, openModeFor(e));
                        }}
                        onAuxClick={(e) => e.button === 1 && open(r, "background")}
                        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                        onDoubleClick={() => open(r, "permanent")}
                        className={cn("group flex h-full items-center gap-2.5 rounded-md pr-1.5 pl-1 hover:bg-accent", isCursor && "bg-selection hover:bg-selection")}
                        title={`${displayTitle(r.gist, showExt)} — ${r.gist.files.map((f) => f.filename).join(", ")}`}
                      >
                        <span
                          role="presentation"
                          aria-hidden
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFold(r.gist.id, !r.collapsed);
                          }}
                          className={cn("flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground", !r.hits.length && "invisible")}
                        >
                          {r.collapsed ? <ChevronRightIcon className="size-3.5" /> : <ChevronDownIcon className="size-3.5" />}
                        </span>
                        <LangBadge language={primaryLanguage(r.gist)} />
                        <span className="min-w-0 shrink truncate text-[14.5px] font-semibold">
                          <Highlight text={displayTitle(r.gist, showExt)} q={pq.text} />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted-foreground">
                          {r.gist.collectionIds.map((id) => colName.get(id)).filter(Boolean).join(", ")}
                        </span>
                        <span className="shrink-0 text-[12.5px] text-muted-foreground tabular-nums" title={r.hits.length ? "Matching lines" : "Matched by title, filename or tags"}>
                          {r.hits.length ? `${r.hits.length}${r.hits.length >= 20 ? "+" : ""} line${r.hits.length === 1 ? "" : "s"}` : shortTime(r.gist.updatedAt)}
                        </span>
                        <CompactCopyButton gist={r.gist} className="size-7" />
                      </div>
                    </GistContextMenu>
                  ) : (
                    <div
                      id={`sr-${it.index}`}
                      role="option"
                      aria-selected={isCursor}
                      onClick={(e) => {
                        setCursor(it.index);
                        open(r, openModeFor(e));
                      }}
                      onAuxClick={(e) => e.button === 1 && open(r, "background")}
                      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                      className={cn("flex h-full cursor-default items-center gap-3 rounded-md pr-3 pl-[42px] font-mono text-[12.5px] hover:bg-accent", isCursor && "bg-selection hover:bg-selection")}
                      title={`${r.hit.filename}:${r.hit.line}`}
                    >
                      <span className="w-8 shrink-0 text-right text-[12px] text-muted-foreground tabular-nums">{r.hit.line}</span>
                      {r.gist.files.length > 1 && <span className="max-w-32 shrink-0 truncate font-sans text-[12px] text-muted-foreground">{r.hit.filename}</span>}
                      <span className="min-w-0 truncate whitespace-pre">
                        <HitText hit={r.hit} />
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {wide && searching && !previewOn && (
        <Tooltip content="Show preview">
          <Button variant="ghost" size="icon-sm" aria-label="Show preview" className="absolute top-2 right-3 text-muted-foreground" onClick={() => void update({ searchPreview: true })}>
            <PanelRightOpenIcon />
          </Button>
        </Tooltip>
      )}
      {showPreview && (
        <>
          <Splitter
            className="w-[9px] -mx-0 border-l"
            onDrag={(dx) => setLocal({ searchPreviewWidth: Math.min(maxPreview, Math.max(320, useSettings.getState().settings.searchPreviewWidth - dx)) })}
            onDragEnd={() => void update({ searchPreviewWidth: useSettings.getState().settings.searchPreviewWidth })}
          />
          <ResultPreview key={current.gist.id} row={current} onOpen={() => open(current, "preview")} width={Math.min(previewWidth, maxPreview)} />
        </>
      )}
    </div>
  );
});
