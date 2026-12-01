import * as React from "react";
import { Command } from "cmdk";
import { Dialog as D } from "radix-ui";
import {
  ActivityIcon,
  BookmarkIcon,
  ClipboardPasteIcon,
  ClockIcon,
  CopyIcon,
  FileCode2Icon,
  FileUpIcon,
  FolderIcon,
  FolderKanbanIcon,
  HistoryIcon,
  CopyCheckIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  LibraryBigIcon,
  MoonIcon,
  PanelLeftIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SearchIcon,
  SettingsIcon,
  GlobeIcon,
  StarIcon,
  SunIcon,
  TextSearchIcon,
} from "lucide-react";
import { api } from "@/lib/ipc";
import { applyFilters, DEFAULT_FILTERS, displayTitle, gistTitle, parseQuery, pinnedFirst, primaryLanguage, sortGists } from "@/lib/gist";
import type { GistSummary } from "@/lib/types";
import { relativeTime, shortTime } from "@/lib/utils";
import { reportError, useCollections, useContentSearch, useGistMap, useGists, useSyncNow } from "@/hooks/queries";
import { useCopy } from "@/hooks/useCopy";
import { toggleExplorer } from "@/hooks/useShortcuts";
import { useUi } from "@/stores/ui";
import { useSettings } from "@/stores/settings";
import { useWorkspace } from "@/stores/workspace";
import { useExplorer, type Scope } from "@/stores/explorer";
import { useDrafts } from "@/stores/drafts";
import { LangBadge } from "./common";
import { TabIcon, tabTitle } from "./shell/TabStrip";
import { Kbd } from "./ui/misc";

const itemCls =
  "flex cursor-default items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] select-none aria-selected:bg-selection data-[disabled=true]:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground";
const groupCls =
  "[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[12px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground ";

/** Quick gist search shared by the palette and the quick-access window. */
export function useGistSearch(query: string, limit = 50): { results: GistSummary[]; hits: Map<string, string> } {
  const { data: gists } = useGists();
  const pq = React.useMemo(() => parseQuery(query), [query]);
  const content = useContentSearch(pq.text);
  return React.useMemo(() => {
    const all = gists ?? [];
    const hits = new Map<string, string>();
    if (pq.text.length >= 3)
      for (const h of content.data ?? []) if (!hits.has(h.gistId)) hits.set(h.gistId, h.text ? `${h.filename}:${h.line}  ${h.text}` : "");
    if (!query.trim()) {
      const recent = [...all]
        .filter((g) => g.lastViewedAt || g.lastCopiedAt || g.favorite)
        .sort(
          (a, b) =>
            Number(b.favorite) - Number(a.favorite) ||
            Math.max(Date.parse(b.lastCopiedAt ?? "") || 0, Date.parse(b.lastViewedAt ?? "") || 0) -
              Math.max(Date.parse(a.lastCopiedAt ?? "") || 0, Date.parse(a.lastViewedAt ?? "") || 0),
        );
      const fill = sortGists(all, "updated").filter((g) => !recent.includes(g));
      return { results: [...recent, ...fill].slice(0, limit), hits };
    }
    const filtered = applyFilters(all, { ...DEFAULT_FILTERS, query }, new Set(hits.keys()));
    const titleHit = (g: GistSummary) => (gistTitle(g).toLowerCase().includes(pq.text.toLowerCase()) ? 1 : 0);
    const ranked = pinnedFirst(sortGists(filtered, "accessed")).sort((a, b) => titleHit(b) - titleHit(a));
    return { results: ranked.slice(0, limit), hits };
  }, [gists, query, pq.text, content.data, limit]);
}

export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  const initialQuery = useUi((s) => s.paletteQuery);
  const setOpen = useUi((s) => s.setPaletteOpen);
  const [raw, setRaw] = React.useState("");
  const [value, setValue] = React.useState("");
  const { data: collections } = useCollections();
  const tabs = useWorkspace((s) => s.tabs);
  const drafts = useDrafts((s) => s.drafts);
  const recentSearches = useExplorer((s) => s.recentSearches);
  const gistMap = useGistMap();
  const mode = raw.startsWith(">") ? "commands" : raw.startsWith("@") ? "tabs" : "all";
  const query = mode === "all" ? raw : raw.slice(1).trimStart();
  const { results, hits } = useGistSearch(mode === "all" ? query : "", 10);
  const { copy } = useCopy();
  const sync = useSyncNow();
  const theme = useSettings((s) => s.settings.theme);
  const settings = useSettings((s) => s.settings);
  const update = useSettings((s) => s.update);
  const shortcuts = useSettings((s) => s.settings.shortcuts);

  React.useEffect(() => {
    if (open) setRaw(initialQuery ?? "");
  }, [open, initialQuery]);

  const run = (fn: () => void) => {
    setOpen(false);
    requestAnimationFrame(fn);
  };
  const ws = useWorkspace.getState();
  const byValue = (v: string) => results.find((g) => `gist:${g.id}` === v);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    const g = byValue(value);
    if (!g) return;
    // List keys, unchanged from v1.0 plus Alt+Enter for a new tab.
    if (e.ctrlKey || e.shiftKey) {
      e.preventDefault();
      run(() => void copy(g.id, e.shiftKey ? (g.files.length > 1 ? "markdown_all" : "markdown") : "auto", null, { toast: true }));
    } else if (e.altKey) {
      e.preventDefault();
      run(() => ws.openGist(g.id, "permanent"));
    }
  };

  const isDark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const q = query.toLowerCase();
  const matches = (label: string) => !q || label.toLowerCase().includes(q);

  const tabItems = tabs
    .map((t) => {
      const g = t.gistId ? gistMap.get(t.gistId) : undefined;
      const title = tabTitle(t, g, t.draftId ? drafts[t.draftId]?.description : undefined);
      return { t, g, title, hay: `${title} ${g?.files.map((f) => f.filename).join(" ") ?? ""}`.toLowerCase() };
    })
    .filter((x) => (mode === "tabs" ? !q || x.hay.includes(q) : !!q && x.hay.includes(q)))
    .slice(0, mode === "tabs" ? 50 : 5);

  const actions = [
    { id: "new", label: "New gist", icon: PlusIcon, kbd: shortcuts.newGist, fn: () => ws.openNew() },
    {
      id: "new-clip",
      label: "New gist from clipboard",
      icon: ClipboardPasteIcon,
      fn: async () => {
        try {
          const text = await api.readClipboard();
          ws.openNew([{ filename: "", content: text }]);
        } catch (e) {
          reportError(e);
        }
      },
    },
    {
      id: "new-import",
      label: "New gist from files…",
      icon: FileUpIcon,
      fn: async () => {
        try {
          const r = await api.importFiles();
          if (r.files.length) ws.openNew(r.files);
        } catch (e) {
          reportError(e);
        }
      },
    },
    { id: "full-search", label: "New search tab (full results)", icon: TextSearchIcon, kbd: shortcuts.fullSearch, fn: () => ws.openSearch(undefined, { newTab: true }) },
    { id: "reopen", label: "Reopen closed tab", icon: RotateCcwIcon, kbd: shortcuts.reopenTab, fn: () => ws.reopen() },
    { id: "sync", label: "Sync with GitHub", icon: RefreshCwIcon, kbd: shortcuts.refresh, fn: () => sync.mutate(false) },
    { id: "full-sync", label: "Full sync (re-check everything)", icon: RefreshCwIcon, fn: () => sync.mutate(true) },
    { id: "theme", label: isDark ? "Switch to light theme" : "Switch to dark theme", icon: isDark ? SunIcon : MoonIcon, fn: () => update({ theme: isDark ? "light" : "dark" }) },
    { id: "explorer", label: "Quick library (over the reader)", icon: PanelLeftIcon, kbd: shortcuts.toggleSidebar, fn: () => toggleExplorer() },
    {
      id: "layout",
      label: settings.libraryLayout === "cards" ? "Library: show as list" : "Library: show as cards",
      icon: LayoutGridIcon,
      fn: () => {
        void update({ libraryLayout: settings.libraryLayout === "cards" ? "list" : "cards" });
        ws.openLibrary();
      },
    },
  ].filter((a) => matches(a.label));

  const nav = [
    { id: "library", label: "Library", icon: LibraryBigIcon, kbd: shortcuts.toggleView, fn: () => ws.openLibrary() },
    { id: "overview", label: "Overview (stats and languages)", icon: LayoutDashboardIcon, fn: () => ws.openSingleton("overview") },
    { id: "collections", label: "Collections", icon: FolderKanbanIcon, fn: () => ws.openSingleton("collections") },
    { id: "activity", label: "Activity", icon: ActivityIcon, fn: () => ws.openSingleton("activity") },
    { id: "settings", label: "Settings", icon: SettingsIcon, kbd: shortcuts.openSettings, fn: () => ws.openSingleton("settings") },
    ...(
      [
        ["mine", "Library: All gists", FileCode2Icon],
        ["starred", "Library: Starred", StarIcon],
        ["favorites", "Library: Favorites", BookmarkIcon],
        ["recent", "Library: Recently viewed", ClockIcon],
        ["copied", "Library: Most copied", CopyCheckIcon],
      ] as const
    ).map(([s, label, icon]) => ({
      id: `scope:${s}`,
      label,
      icon,
      fn: () => {
        useExplorer.getState().setScope(s as Scope);
        ws.openLibrary();
      },
    })),
    ...(collections ?? []).map((c) => ({
      id: `col:${c.id}`,
      label: `Collection: ${c.name}`,
      icon: FolderIcon,
      fn: () => {
        useExplorer.getState().setScope(`collection:${c.id}`);
        ws.openLibrary();
      },
    })),
  ].filter((n) => matches(n.label));

  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/30 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <D.Content
          className="fixed top-[10vh] left-1/2 z-50 w-[min(700px,calc(100%-2rem))] -translate-x-1/2 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in-0"
          aria-describedby={undefined}
        >
          <D.Title className="sr-only">Command palette</D.Title>
          <Command shouldFilter={false} value={value} onValueChange={setValue} onKeyDown={onKeyDown} loop>
            <div className="flex items-center gap-2 border-b px-3">
              <SearchIcon className="size-4 text-muted-foreground" />
              <Command.Input
                value={raw}
                onValueChange={setRaw}
                placeholder="Search gists and code · > commands · @ open tabs"
                className="h-12 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground"
              />
              <Kbd keys="Escape" />
            </div>
            <Command.List className="max-h-[min(62vh,520px)] overflow-y-auto p-1.5">
              <Command.Empty className="py-8 text-center text-[13px] text-muted-foreground">No results.</Command.Empty>

              {mode !== "commands" && tabItems.length > 0 && (
                <Command.Group heading="Open tabs" className={groupCls}>
                  {tabItems.map(({ t, g, title }) => (
                    <Command.Item key={t.id} value={`tab:${t.id}`} onSelect={() => run(() => ws.activate(t.id))} className={itemCls}>
                      <TabIcon tab={t} gist={g} />
                      <span className="min-w-0 flex-1 truncate">{title}</span>
                      <span className="text-[12px] text-muted-foreground">tab</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {mode === "all" && results.length > 0 && (
                <Command.Group heading={query ? "Gists" : "Recent & favorites"} className={groupCls}>
                  {results.map((g) => (
                    <Command.Item key={g.id} value={`gist:${g.id}`} onSelect={() => run(() => ws.openGist(g.id, "preview"))} className={itemCls}>
                      <LangBadge language={primaryLanguage(g)} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium" title={g.files.map((f) => f.filename).join(", ")}>
                            {displayTitle(g, useSettings.getState().settings.showExtensions)}
                          </span>
                          {g.favorite && <BookmarkIcon className="!size-3 fill-primary !text-primary" />}
                          {g.isStarred && <StarIcon className="!size-3 fill-star !text-star" />}
                        </div>
                        <div className="truncate font-mono text-[12px] text-muted-foreground">{hits.get(g.id) || g.files.map((f) => f.filename).join(", ")}</div>
                      </div>
                      {g.public && <GlobeIcon className="!size-[13px]" aria-label="Public" />}
                      <span className="w-14 shrink-0 text-right text-[12px] text-muted-foreground" title={relativeTime(g.updatedAt)}>
                        {shortTime(g.updatedAt)}
                      </span>
                    </Command.Item>
                  ))}
                  {query.trim() && (
                    <Command.Item value="see-all" onSelect={() => run(() => ws.openSearch(query))} className={itemCls}>
                      <TextSearchIcon />
                      <span className="flex-1">
                        See all results for “<span className="font-medium">{query}</span>”
                      </span>
                      <Kbd keys={shortcuts.fullSearch ?? "Ctrl+Shift+F"} />
                    </Command.Item>
                  )}
                </Command.Group>
              )}

              {mode === "all" && !query && recentSearches.length > 0 && (
                <Command.Group heading="Recent searches" className={groupCls}>
                  {recentSearches.slice(0, 5).map((s) => (
                    <Command.Item key={s} value={`recent:${s}`} onSelect={() => setRaw(s)} className={itemCls}>
                      <HistoryIcon />
                      <span className="flex-1 truncate">{s}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {mode !== "tabs" && actions.length > 0 && (
                <Command.Group heading="Commands" className={groupCls}>
                  {actions.map((a) => (
                    <Command.Item key={a.id} value={`action:${a.id}`} onSelect={() => run(() => void a.fn())} className={itemCls}>
                      <a.icon />
                      <span className="flex-1">{a.label}</span>
                      {a.kbd && <Kbd keys={a.kbd} />}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {mode !== "tabs" && nav.length > 0 && (
                <Command.Group heading="Go to" className={groupCls}>
                  {nav.map((n) => (
                    <Command.Item key={n.id} value={`nav:${n.id}`} onSelect={() => run(n.fn)} className={itemCls}>
                      <n.icon />
                      <span className="flex-1">{n.label}</span>
                      {"kbd" in n && n.kbd && <Kbd keys={n.kbd as string} />}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-3 py-2 text-[12px] text-muted-foreground">
              <span className="flex items-center gap-1">
                <Kbd keys="Enter" /> open
              </span>
              <span className="flex items-center gap-1">
                <CopyIcon className="size-3" /> <Kbd keys="Ctrl+Enter" /> copy
              </span>
              <span className="flex items-center gap-1">
                <Kbd keys="Shift+Enter" /> copy Markdown
              </span>
              <span className="flex items-center gap-1">
                <Kbd keys="Alt+Enter" /> new tab
              </span>
            </div>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
