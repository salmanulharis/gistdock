import { create } from "zustand";
import { DEFAULT_FILTERS, type Filters } from "@/lib/gist";
import type { GroupKey } from "@/lib/explorer";
import type { ViewMode } from "@/lib/types";

export type Scope = "mine" | "starred" | "favorites" | "recent" | "copied" | `collection:${number}`;

/** Search options of the Library's built-in search (its text is the scope's filter query). */
export interface LibrarySearch {
  matchCase: boolean;
  wholeWord: boolean;
  within: "all" | "titles" | "contents";
  collapsed: string[];
}
const DEFAULT_LIB_SEARCH: LibrarySearch = { matchCase: false, wholeWord: false, within: "all", collapsed: [] };

export interface ScopeState {
  /** The gist sidebar's filter (its text is `filters.query`); sort and filters are shared with the Library. */
  filters: Filters;
  /** The Library's own search text (1.2.2: independent of the sidebar filter). */
  libQuery: string;
  group: GroupKey;
  collapsed: string[];
  scrollTop: number;
}

export const defaultScopeState = (scope: Scope): ScopeState => ({
  filters: { ...DEFAULT_FILTERS },
  libQuery: "",
  group: scope === "recent" || scope === "copied" ? "none" : "date",
  collapsed: [],
  scrollTop: 0,
});

// Stable default objects: selectors must return referentially stable values.
const defaults = new Map<string, ScopeState>();
function stableDefault(scope: Scope): ScopeState {
  let d = defaults.get(scope);
  if (!d) defaults.set(scope, (d = defaultScopeState(scope)));
  return d;
}

/** 2 (1.2.2): Library search text is stored apart from the sidebar filter. */
const PERSIST_VERSION = 2;

export interface ExplorerPersisted {
  version?: number;
  scope: Scope;
  scopes: Partial<Record<Scope, ScopeState>>;
  browseView: ViewMode;
  collectionsOpen: boolean;
  recentSearches: string[];
  /** v1.3: grouping of the Library list (the quick/docked list keeps per-scope grouping). */
  libGroup: GroupKey;
  libSearch: LibrarySearch;
}

interface ExplorerStore extends ExplorerPersisted {
  /** Keyboard cursor in the explorer list (not persisted). */
  cursorId: string | null;
  focusTick: number;
  /** Pending one-shot focus request for a search field (consumed by its owner). */
  focusTarget: "library" | "panel" | null;
  setScope: (s: Scope) => void;
  scopeState: (s?: Scope) => ScopeState;
  patchScope: (p: Partial<ScopeState>, s?: Scope) => void;
  setFilters: (p: Partial<Filters>, s?: Scope) => void;
  setCursor: (id: string | null) => void;
  focusFilter: (target?: "library" | "panel") => void;
  consumeFocus: (target: "library" | "panel") => boolean;
  setBrowseView: (v: ViewMode) => void;
  setCollectionsOpen: (v: boolean) => void;
  addRecentSearch: (q: string) => void;
  setLibGroup: (g: GroupKey) => void;
  patchLibSearch: (p: Partial<LibrarySearch>) => void;
  hydrate: (p: Partial<ExplorerPersisted> | undefined) => void;
  persisted: () => ExplorerPersisted;
}

export const useExplorer = create<ExplorerStore>((set, get) => ({
  scope: "mine",
  scopes: {},
  browseView: "cards",
  collectionsOpen: true,
  recentSearches: [],
  libGroup: "none",
  libSearch: DEFAULT_LIB_SEARCH,
  cursorId: null,
  focusTick: 0,
  focusTarget: null,
  setScope: (scope) => set({ scope, cursorId: null }),
  scopeState: (s) => {
    const scope = s ?? get().scope;
    return get().scopes[scope] ?? stableDefault(scope);
  },
  patchScope: (p, s) => {
    const scope = s ?? get().scope;
    set((st) => ({ scopes: { ...st.scopes, [scope]: { ...(st.scopes[scope] ?? stableDefault(scope)), ...p } } }));
  },
  setFilters: (p, s) => {
    const cur = get().scopeState(s);
    get().patchScope({ filters: { ...cur.filters, ...p } }, s);
  },
  setCursor: (cursorId) => set({ cursorId }),
  focusFilter: (target = "panel") => set((s) => ({ focusTick: s.focusTick + 1, focusTarget: target })),
  consumeFocus: (target) => {
    if (get().focusTarget !== target) return false;
    set({ focusTarget: null });
    return true;
  },
  setBrowseView: (browseView) => set({ browseView }),
  setCollectionsOpen: (collectionsOpen) => set({ collectionsOpen }),
  addRecentSearch: (q) => {
    const t = q.trim();
    if (t.length < 2) return;
    set((s) => ({ recentSearches: [t, ...s.recentSearches.filter((x) => x !== t)].slice(0, 10) }));
  },
  setLibGroup: (libGroup) => set({ libGroup }),
  patchLibSearch: (p) => set((st) => ({ libSearch: { ...st.libSearch, ...p } })),
  hydrate: (p) => {
    if (!p) return;
    set({
      scope: (p.scope as Scope) ?? "mine",
      scopes: migrateScopes(p.scopes ?? {}, p.version ?? 1),
      browseView: p.browseView === "list" ? "list" : "cards",
      collectionsOpen: p.collectionsOpen ?? true,
      recentSearches: Array.isArray(p.recentSearches) ? p.recentSearches.slice(0, 10) : [],
      libGroup: (["none", "date", "language", "visibility", "collection"] as GroupKey[]).includes(p.libGroup as GroupKey) ? (p.libGroup as GroupKey) : "none",
      libSearch: { ...DEFAULT_LIB_SEARCH, ...(p.libSearch && typeof p.libSearch === "object" ? p.libSearch : {}) },
    });
  },
  persisted: () => {
    const { scope, scopes, browseView, collectionsOpen, recentSearches, libGroup, libSearch } = get();
    return { version: PERSIST_VERSION, scope, scopes, browseView, collectionsOpen, recentSearches, libGroup, libSearch };
  },
}));

/**
 * Before 1.2.2 the Library search and the sidebar filter shared one text, so a
 * Library search silently filtered the sidebar (even after a restart). That
 * text was almost always typed in the Library: it moves to the Library search;
 * sort, filters and grouping (intentional preferences) are kept as they are.
 */
export function migrateScopes(scopes: Partial<Record<Scope, ScopeState>>, version: number): Partial<Record<Scope, ScopeState>> {
  const out: Partial<Record<Scope, ScopeState>> = {};
  for (const [k, v] of Object.entries(scopes) as [Scope, ScopeState | undefined][]) {
    if (!v) continue;
    const filters = { ...DEFAULT_FILTERS, ...v.filters };
    if (version < 2) out[k] = { ...v, filters: { ...filters, query: "" }, libQuery: filters.query ?? "" };
    else out[k] = { ...v, filters, libQuery: typeof v.libQuery === "string" ? v.libQuery : "" };
  }
  return out;
}
