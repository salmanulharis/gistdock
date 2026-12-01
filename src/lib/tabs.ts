// Chrome-style tab model as pure functions (unit tested in tabs.test.ts).
// Invariants:
//  * pinned tabs always come first;
//  * at most one tab per gist (opening an open gist focuses it);
//  * at most one preview tab; it is only ever *replaced* when it is clean
//    (no draft, not editing) — dirty work is never discarded by navigation.

import type { Filters } from "./gist";

/**
 * "library" (v1.3) is the pinned, always-first Library tab; "overview" is the
 * former Home page (stats and languages). "home" and "browse" are legacy
 * kinds from v1.1/v1.2 and migrate to the Library.
 */
export type TabKind = "gist" | "library" | "overview" | "home" | "search" | "browse" | "settings" | "activity" | "collections" | "new";
export type FileMode = "code" | "preview" | "raw" | "formatted";

export interface FileView {
  scrollTop?: number;
  anchor?: number;
  head?: number;
  mode?: FileMode;
}

export interface SearchTabState {
  query: string;
  filters: Filters;
  matchCase: boolean;
  wholeWord: boolean;
  collapsed: string[];
  scrollTop: number;
  /** v1.2: where the text query applies (default "all"). */
  within?: "all" | "titles" | "contents";
}

/** One-shot navigation target (search result → file/line). Not persisted. */
export interface JumpTarget {
  file: string;
  line: number;
  column?: number;
  length?: number;
  query?: string;
  nonce: number;
}

export interface Tab {
  id: string;
  kind: TabKind;
  gistId?: string;
  pinned: boolean;
  preview: boolean;
  activeFile?: string;
  files: Record<string, FileView>;
  detailsOpen?: boolean;
  detailsTab?: "info" | "comments" | "history" | "forks";
  editing?: boolean;
  draftId?: string;
  search?: SearchTabState;
  jump?: JumpTarget;
}

export interface HistoryEntry {
  tabId: string;
  file?: string;
}

export interface TabsState {
  tabs: Tab[];
  activeId: string | null;
  closed: Tab[];
  history: HistoryEntry[];
  histIndex: number;
}

export const MAX_CLOSED = 25;
export const MAX_HISTORY = 60;
export const SINGLETONS: TabKind[] = ["library", "overview", "home", "settings", "activity", "collections", "browse"];

let seq = 0;
export function newTabId(): string {
  seq = (seq + 1) % 1e6;
  return `t${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export const emptyTabs = (): TabsState => ({ tabs: [], activeId: null, closed: [], history: [], histIndex: -1 });

export function makeTab(kind: TabKind, extra: Partial<Tab> = {}): Tab {
  return { id: newTabId(), kind, pinned: false, preview: false, files: {}, ...extra };
}

/** A tab holds work that must not be dropped by preview replacement or bulk close. */
export type DirtyCheck = (tab: Tab) => boolean;

const pinnedCount = (tabs: Tab[]) => tabs.filter((t) => t.pinned).length;

function insertAfterActive(s: TabsState, tab: Tab): Tab[] {
  const tabs = [...s.tabs];
  const activeIdx = tabs.findIndex((t) => t.id === s.activeId);
  // From the Library, tabs open at the end, in the order you open them.
  let idx = activeIdx >= 0 && tabs[activeIdx].kind !== "library" ? activeIdx + 1 : tabs.length;
  idx = Math.max(idx, pinnedCount(tabs));
  tabs.splice(idx, 0, tab);
  return tabs;
}

function pushHistory(s: TabsState, entry: HistoryEntry): Pick<TabsState, "history" | "histIndex"> {
  const cur = s.history[s.histIndex];
  if (cur && cur.tabId === entry.tabId && cur.file === entry.file) return { history: s.history, histIndex: s.histIndex };
  const history = [...s.history.slice(0, s.histIndex + 1), entry].slice(-MAX_HISTORY);
  return { history, histIndex: history.length - 1 };
}

export function activate(s: TabsState, id: string, file?: string): TabsState {
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab) return s;
  return { ...s, activeId: id, ...pushHistory(s, { tabId: id, file: file ?? tab.activeFile }) };
}

export type OpenMode = "preview" | "permanent" | "background";

export interface OpenResult {
  state: TabsState;
  tabId: string;
}

/**
 * Opens a gist. Existing tab → focus (and promote if opened permanently).
 * Preview → reuse the clean preview tab, else create one.
 */
export function openGist(s: TabsState, gistId: string, mode: OpenMode, isDirty: DirtyCheck, previewsEnabled = true): OpenResult {
  const existing = s.tabs.find((t) => t.kind === "gist" && t.gistId === gistId);
  if (existing) {
    let tabs = s.tabs;
    if (mode !== "preview" && existing.preview) tabs = tabs.map((t) => (t.id === existing.id ? { ...t, preview: false } : t));
    const next = { ...s, tabs };
    return { state: mode === "background" ? next : activate(next, existing.id), tabId: existing.id };
  }
  const usePreview = mode === "preview" && previewsEnabled;
  if (usePreview) {
    const prev = s.tabs.find((t) => t.preview);
    if (prev && !isDirty(prev) && !prev.editing && !prev.pinned) {
      const replacement: Tab = { ...makeTab("gist", { gistId, preview: true }), id: newTabId() };
      const tabs = s.tabs.map((t) => (t.id === prev.id ? replacement : t));
      const closed = [prev, ...s.closed].slice(0, MAX_CLOSED);
      return { state: activate({ ...s, tabs, closed }, replacement.id), tabId: replacement.id };
    }
  }
  const tab = makeTab("gist", { gistId, preview: usePreview });
  const tabs = insertAfterActive(s, tab);
  const next = { ...s, tabs };
  return { state: mode === "background" ? next : activate(next, tab.id), tabId: tab.id };
}

/** Opens (or focuses) a singleton tab such as Home or Settings. */
export function openSingleton(s: TabsState, kind: TabKind): OpenResult {
  if (kind === "browse" || kind === "home" || kind === "library") {
    const lib = ensureLibrary(s);
    const id = lib.tabs[0].id;
    return { state: activate(lib, id), tabId: id };
  }
  const existing = s.tabs.find((t) => t.kind === kind);
  if (existing) return { state: activate(s, existing.id), tabId: existing.id };
  const tab = makeTab(kind);
  return { state: activate({ ...s, tabs: insertAfterActive(s, tab) }, tab.id), tabId: tab.id };
}

export function openTab(s: TabsState, tab: Tab, background = false): OpenResult {
  const next = { ...s, tabs: insertAfterActive(s, tab) };
  return { state: background ? next : activate(next, tab.id), tabId: tab.id };
}

export function updateTab(s: TabsState, id: string, patch: Partial<Tab> | ((t: Tab) => Partial<Tab>)): TabsState {
  return {
    ...s,
    tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...(typeof patch === "function" ? patch(t) : patch) } : t)),
  };
}

export function promote(s: TabsState, id: string): TabsState {
  return updateTab(s, id, { preview: false });
}

/** Removes tabs (caller has already confirmed dirty ones). */
export function closeTabs(s: TabsState, ids: string[]): TabsState {
  const set = new Set(ids.filter((id) => s.tabs.find((t) => t.id === id)?.kind !== "library"));
  if (!set.size) return s;
  let activeId = s.activeId;
  if (activeId && set.has(activeId)) {
    // Like Chrome: the nearest surviving tab to the right, else to the left.
    const i = s.tabs.findIndex((t) => t.id === s.activeId);
    const right = s.tabs.slice(i + 1).find((t) => !set.has(t.id));
    const left = s.tabs.slice(0, i).reverse().find((t) => !set.has(t.id));
    activeId = (right ?? left)?.id ?? null;
  }
  const removed = s.tabs.filter((t) => set.has(t.id)).map(({ jump: _j, ...t }) => t as Tab);
  const tabs = s.tabs.filter((t) => !set.has(t.id));
  const closed = [...removed.reverse(), ...s.closed].slice(0, MAX_CLOSED);
  const history = s.history.filter((h) => !set.has(h.tabId));
  // Keep pointing at the same entry: subtract removed entries at or before it.
  const removedBefore = s.history.slice(0, s.histIndex + 1).filter((h) => set.has(h.tabId)).length;
  const histIndex = Math.max(history.length ? 0 : -1, Math.min(history.length - 1, s.histIndex - removedBefore));
  const next: TabsState = { tabs, activeId, closed, history, histIndex };
  return activeId && activeId !== s.activeId ? activate(next, activeId) : next;
}

/** Ids for bulk close: never pinned tabs or tabs holding unsaved work. */
export function bulkCloseIds(s: TabsState, which: "others" | "right" | "saved", refId: string | null, isDirty: DirtyCheck) {
  const idx = s.tabs.findIndex((t) => t.id === refId);
  const candidates = s.tabs.filter((t, i) => {
    if (t.pinned) return false;
    if (which === "others") return t.id !== refId;
    if (which === "right") return idx >= 0 && i > idx;
    return true;
  });
  const close = candidates.filter((t) => !isDirty(t)).map((t) => t.id);
  const kept = candidates.filter((t) => isDirty(t)).map((t) => t.id);
  return { close, kept };
}

/** The open tab that already shows what `t` showed (same gist, singleton kind or draft). */
export function findEquivalent(tabs: Tab[], t: Tab): Tab | undefined {
  return tabs.find(
    (x) =>
      (t.kind === "gist" && x.kind === "gist" && x.gistId === t.gistId) ||
      (SINGLETONS.includes(t.kind) && x.kind === t.kind) ||
      (t.kind === "search" && x.kind === "search" && (x.search?.query ?? "") === (t.search?.query ?? "")) ||
      (!!t.draftId && x.draftId === t.draftId),
  );
}

/** Drops a gist from the reopen-closed-tab history (e.g. after it was deleted). */
export function forgetGist(s: TabsState, gistId: string): TabsState {
  const closed = s.closed.filter((t) => !(t.kind === "gist" && t.gistId === gistId));
  return closed.length === s.closed.length ? s : { ...s, closed };
}

export function reopenClosed(s: TabsState): TabsState {
  const [tab, ...rest] = s.closed;
  if (!tab) return s;
  const existing = findEquivalent(s.tabs, tab);
  if (existing) return activate({ ...s, closed: rest }, existing.id);
  const restored: Tab = { ...tab, preview: false, pinned: false };
  return activate({ ...s, tabs: insertAfterActive(s, restored), closed: rest }, restored.id);
}

export function setPinned(s: TabsState, id: string, pinned: boolean): TabsState {
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab || tab.kind === "library") return s;
  const others = s.tabs.filter((t) => t.id !== id);
  const updated = { ...tab, pinned, preview: false };
  const pc = pinnedCount(others);
  const tabs = [...others];
  tabs.splice(Math.max(pc, libraryFirst(others)), 0, updated);
  return { ...s, tabs };
}

/** Moves a tab to `toIndex`, clamped so pinned and unpinned groups stay separate. */
export function moveTab(s: TabsState, id: string, toIndex: number): TabsState {
  const from = s.tabs.findIndex((t) => t.id === id);
  if (from < 0) return s;
  const tab = s.tabs[from];
  if (tab.kind === "library") return s;
  const rest = s.tabs.filter((t) => t.id !== id);
  const pc = pinnedCount(rest);
  const lo = tab.pinned ? libraryFirst(rest) : pc;
  const hi = tab.pinned ? pc : rest.length;
  const idx = Math.min(hi, Math.max(lo, toIndex));
  rest.splice(idx, 0, tab);
  return { ...s, tabs: rest };
}

export function cycle(s: TabsState, delta: number): TabsState {
  if (!s.tabs.length) return s;
  const i = Math.max(0, s.tabs.findIndex((t) => t.id === s.activeId));
  const n = (i + delta + s.tabs.length) % s.tabs.length;
  return activate(s, s.tabs[n].id);
}

export function activateIndex(s: TabsState, index: number): TabsState {
  if (!s.tabs.length) return s;
  const t = index === -1 ? s.tabs[s.tabs.length - 1] : s.tabs[index];
  return t ? activate(s, t.id) : s;
}

export function canGoBack(s: TabsState) {
  return s.histIndex > 0;
}
export function canGoForward(s: TabsState) {
  return s.histIndex < s.history.length - 1;
}

/** Moves through history without recording a new entry. Returns the target entry. */
export function go(s: TabsState, delta: -1 | 1): { state: TabsState; entry: HistoryEntry | null } {
  let i = s.histIndex + delta;
  while (i >= 0 && i < s.history.length) {
    const e = s.history[i];
    if (s.tabs.some((t) => t.id === e.tabId)) {
      const tabs = e.file ? s.tabs.map((t) => (t.id === e.tabId ? { ...t, activeFile: e.file } : t)) : s.tabs;
      return { state: { ...s, tabs, activeId: e.tabId, histIndex: i }, entry: e };
    }
    i += delta;
  }
  return { state: s, entry: null };
}

/** Records a file switch inside a tab as a history location. */
export function recordFile(s: TabsState, tabId: string, file: string): TabsState {
  const next = updateTab(s, tabId, { activeFile: file });
  return { ...next, ...pushHistory(next, { tabId, file }) };
}

// ------------------------------------------------------------ persistence

export interface PersistedTabs {
  version: 1;
  tabs: Tab[];
  activeId: string | null;
  closed: Tab[];
}

export function serialize(s: TabsState): PersistedTabs {
  const strip = ({ jump: _j, ...t }: Tab) => t as Tab;
  return { version: 1, tabs: s.tabs.map(strip), activeId: s.activeId, closed: s.closed.slice(0, MAX_CLOSED).map(strip) };
}

/** Restores tabs defensively: unknown kinds and malformed entries are dropped. */
export function deserialize(p: unknown): TabsState {
  const s = emptyTabs();
  if (!p || typeof p !== "object" || (p as PersistedTabs).version !== 1) return s;
  const kinds: TabKind[] = ["gist", "library", "overview", "home", "search", "browse", "settings", "activity", "collections", "new"];
  const ok = (t: Tab) => t && typeof t.id === "string" && kinds.includes(t.kind) && (t.kind !== "gist" || typeof t.gistId === "string");
  const norm = (t: Tab): Tab => ({ ...t, files: t.files && typeof t.files === "object" ? t.files : {}, pinned: !!t.pinned, preview: !!t.preview });
  const raw = (p as PersistedTabs).tabs ?? [];
  const seenGists = new Set<string>();
  const tabs = (Array.isArray(raw) ? raw : []).filter(ok).map(norm).filter((t) => {
    if (t.kind !== "gist") return true;
    if (seenGists.has(t.gistId!)) return false;
    seenGists.add(t.gistId!);
    return true;
  });
  const pinned = tabs.filter((t) => t.pinned);
  const unpinned = tabs.filter((t) => !t.pinned);
  let previewSeen = false;
  const ordered = [...pinned, ...unpinned].map((t) => {
    if (t.preview && (previewSeen || t.editing || t.draftId)) return { ...t, preview: false };
    if (t.preview) previewSeen = true;
    return t;
  });
  const activeId = ordered.some((t) => t.id === (p as PersistedTabs).activeId) ? (p as PersistedTabs).activeId : (ordered[0]?.id ?? null);
  const closedRaw = (p as PersistedTabs).closed;
  const closed = (Array.isArray(closedRaw) ? closedRaw : []).filter(ok).map(norm).slice(0, MAX_CLOSED);
  const base: TabsState = { tabs: ordered, activeId, closed, history: [], histIndex: -1 };
  return activeId ? activate(base, activeId) : base;
}

// ------------------------------------------------------------ library tab (v1.3)

/** 1 when the first tab is the Library (other pinned tabs go after it). */
function libraryFirst(tabs: Tab[]): number {
  return tabs[0]?.kind === "library" ? 1 : 0;
}

export const isLibrary = (t: Tab | undefined) => t?.kind === "library";

/**
 * Guarantees exactly one Library tab, pinned and first. Also migrates
 * v1.1/v1.2 workspaces: the old Home and Browse tabs become the Library
 * (if one of them was active, the Library is). Everything else — gist tabs,
 * every Search tab with its query, filters, folds and scroll, drafts and
 * pins — is kept exactly as it was.
 */
export function ensureLibrary(s: TabsState): TabsState {
  const replaced = new Set(s.tabs.filter((t) => t.kind === "browse" || t.kind === "home").map((t) => t.id));
  const libs = s.tabs.filter((t) => t.kind === "library");
  const ok = libs.length === 1 && s.tabs[0] === libs[0] && libs[0].pinned && !replaced.size;
  if (ok) return s;
  const lib: Tab = libs[0] ? { ...libs[0], pinned: true, preview: false } : makeTab("library", { pinned: true });
  const rest = s.tabs.filter((t) => t.kind !== "library" && !replaced.has(t.id));
  const tabs = [lib, ...rest.filter((t) => t.pinned), ...rest.filter((t) => !t.pinned)];
  const wasActive = s.activeId && (replaced.has(s.activeId) || libs.some((l) => l.id === s.activeId));
  const activeId = wasActive || !s.activeId || !tabs.some((t) => t.id === s.activeId) ? lib.id : s.activeId;
  const gone = new Set([...replaced, ...libs.slice(1).map((l) => l.id)]);
  const history = s.history.map((h) => (gone.has(h.tabId) ? { ...h, tabId: lib.id, file: undefined } : h));
  const closed = s.closed.filter((t) => t.kind !== "browse" && t.kind !== "home" && t.kind !== "library");
  return { tabs, activeId, closed, history, histIndex: Math.min(s.histIndex, history.length - 1) };
}
