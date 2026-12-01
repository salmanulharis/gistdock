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
  filters: Filters;
  group: GroupKey;
  collapsed: string[];
  scrollTop: number;
}

export const defaultScopeState = (scope: Scope): ScopeState => ({
  filters: { ...DEFAULT_FILTERS },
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

export interface ExplorerPersisted {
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
      scopes: p.scopes ?? {},
      browseView: p.browseView === "list" ? "list" : "cards",
      collectionsOpen: p.collectionsOpen ?? true,
      recentSearches: Array.isArray(p.recentSearches) ? p.recentSearches.slice(0, 10) : [],
      libGroup: (["none", "date", "language", "visibility", "collection"] as GroupKey[]).includes(p.libGroup as GroupKey) ? (p.libGroup as GroupKey) : "none",
      libSearch: { ...DEFAULT_LIB_SEARCH, ...(p.libSearch && typeof p.libSearch === "object" ? p.libSearch : {}) },
    });
  },
  persisted: () => {
    const { scope, scopes, browseView, collectionsOpen, recentSearches, libGroup, libSearch } = get();
    return { scope, scopes, browseView, collectionsOpen, recentSearches, libGroup, libSearch };
  },
}));
