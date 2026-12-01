import { create } from "zustand";
import { toast } from "sonner";
import { api, toAppError } from "@/lib/ipc";
import * as T from "@/lib/tabs";
import { isDraftDirty } from "@/lib/draft";
import { useDrafts } from "./drafts";
import { useExplorer, type ExplorerPersisted } from "./explorer";
import { useSettings } from "./settings";
import { askChoice, confirmAction } from "./ui";
import { publishDraft } from "./publish";
import { DEFAULT_FILTERS } from "@/lib/gist";
import type { GistSummary } from "@/lib/types";
import { qk, queryClient } from "@/hooks/queries";

/** A tab holds unsaved work if its draft has changes or exists on disk. */
export function tabIsDirty(tab: T.Tab): boolean {
  if (!tab.draftId) return false;
  const d = useDrafts.getState().drafts[tab.draftId];
  return !!d && (isDraftDirty(d) || d.savedRevision > 0);
}

interface WorkspaceStore extends T.TabsState {
  hydrated: boolean;
  /** Account whose tabs/drafts are loaded (null until hydrated). */
  account: string | null;
  /** Saves and unloads the current account's workspace (sign-out / account switch). */
  unload: () => Promise<void>;
  hydrate: (account: string) => Promise<void>;
  activate: (id: string) => void;
  openGist: (gistId: string, mode?: T.OpenMode, jump?: Omit<T.JumpTarget, "nonce">) => void;
  openSingleton: (kind: T.TabKind) => void;
  /**
   * Opens a Search tab. Several can stay open, each with its own state.
   * Without `newTab`, an empty Search tab (or one already showing `query`) is
   * reused instead of piling up blank tabs.
   */
  openSearch: (query?: string, opts?: { newTab?: boolean; state?: Partial<T.SearchTabState>; background?: boolean }) => void;
  /** Focuses the pinned Library tab. */
  openLibrary: () => void;
  openNew: (initial?: { filename: string; content: string }[]) => void;
  update: (id: string, patch: Partial<T.Tab> | ((t: T.Tab) => Partial<T.Tab>)) => void;
  setActiveFile: (id: string, file: string) => void;
  setFileView: (id: string, file: string, view: T.FileView) => void;
  promote: (id: string) => void;
  close: (id: string) => Promise<boolean>;
  closeMany: (which: "others" | "right" | "saved", refId: string | null) => void;
  pin: (id: string, pinned: boolean) => void;
  move: (id: string, toIndex: number) => void;
  reopen: () => void;
  /** Removes a (deleted) gist from the reopen history. */
  forgetGist: (gistId: string) => void;
  cycle: (delta: number) => void;
  activateIndex: (i: number) => void;
  back: () => void;
  forward: () => void;
  attachDraft: (tabId: string, draftId: string | undefined, editing: boolean) => void;
  /** Reopens a kept draft in its own tab. */
  openDraft: (draftId: string, gistId: string | null) => void;
}

const previewsOn = () => useSettings.getState().settings.previewTabs;
const defaultSearch = (): T.SearchTabState => ({ query: "", filters: { ...DEFAULT_FILTERS }, matchCase: false, wholeWord: false, collapsed: [], scrollTop: 0, within: "all" });

export const useWorkspace = create<WorkspaceStore>((set, get) => {
  const apply = (s: T.TabsState) => set({ tabs: s.tabs, activeId: s.activeId, closed: s.closed, history: s.history, histIndex: s.histIndex });
  const state = (): T.TabsState => {
    const { tabs, activeId, closed, history, histIndex } = get();
    return { tabs, activeId, closed, history, histIndex };
  };

  return {
    ...T.emptyTabs(),
    hydrated: false,
    account: null,

    unload: async () => {
      if (get().hydrated) {
        await useDrafts.getState().flushAll();
        await saveWorkspaceNow();
      }
      useDrafts.getState().reset();
      set({ ...T.emptyTabs(), hydrated: false, account: null });
    },

    hydrate: async (account) => {
      let restored = T.emptyTabs();
      try {
        const raw = await api.getWorkspace();
        if (raw) {
          const parsed = JSON.parse(raw);
          restored = T.deserialize(parsed?.tabs);
          useExplorer.getState().hydrate(parsed?.explorer as Partial<ExplorerPersisted>);
        }
      } catch {
        /* corrupt workspace: start fresh, drafts are stored separately */
      }

      // Drafts are the source of truth for unsaved work — make every draft reachable.
      let drafts: Awaited<ReturnType<ReturnType<typeof useDrafts.getState>["hydrate"]>> = [];
      try {
        drafts = await useDrafts.getState().hydrate();
      } catch (e) {
        toast.error("Couldn't read saved drafts", { description: toAppError(e).message });
      }
      const draftIds = new Set(drafts.map((d) => d.id));
      let s = restored;
      if (useSettings.getState().settings.startup === "home") {
        s = { ...s, tabs: s.tabs.filter((t) => t.pinned || (t.draftId && draftIds.has(t.draftId))) };
      }
      // Tabs pointing at drafts that no longer exist go back to view mode.
      s = { ...s, tabs: s.tabs.filter((t) => t.kind !== "new" || (t.draftId && draftIds.has(t.draftId))).map((t) => (t.draftId && !draftIds.has(t.draftId) ? { ...t, draftId: undefined, editing: false } : t)) };
      for (const d of drafts) {
        if (s.tabs.some((t) => t.draftId === d.id)) continue;
        const existing = d.gistId ? s.tabs.find((t) => t.kind === "gist" && t.gistId === d.gistId) : undefined;
        if (existing) s = T.updateTab(s, existing.id, { draftId: d.id, editing: true, preview: false });
        else s = T.openTab(s, T.makeTab(d.gistId ? "gist" : "new", { gistId: d.gistId ?? undefined, draftId: d.id, editing: true }), true).state;
      }
      // v1.3: one pinned Library tab first; old Home/Browse tabs become it.
      s = T.ensureLibrary(s);
      if (!s.activeId || !s.tabs.some((t) => t.id === s.activeId)) s = T.activate(s, s.tabs[0].id);
      apply(s);
      set({ hydrated: true, account });
    },

    activate: (id) => apply(T.activate(state(), id)),

    openGist: (gistId, mode = "preview", jump) => {
      const r = T.openGist(state(), gistId, mode, tabIsDirty, previewsOn());
      let s = r.state;
      if (jump)
        s = T.updateTab(s, r.tabId, (t) => ({
          activeFile: jump.file,
          jump: { ...jump, nonce: Date.now() },
          // Show code (not a Markdown preview / formatted JSON) so the line exists.
          files: { ...t.files, [jump.file]: { ...t.files[jump.file], mode: "code" } },
        }));
      apply(s);
    },

    openSingleton: (kind) => apply(T.openSingleton(state(), kind).state),

    openSearch: (query, opts) => {
      const s = state();
      const q = query ?? opts?.state?.query ?? "";
      if (!opts?.newTab) {
        const reuse =
          s.tabs.find((t) => t.kind === "search" && t.id === s.activeId && !t.search?.query) ??
          s.tabs.find((t) => t.kind === "search" && (t.search?.query ?? "") === q) ??
          s.tabs.find((t) => t.kind === "search" && !t.search?.query);
        if (reuse) {
          const patch = q && reuse.search?.query !== q ? { search: { ...(reuse.search ?? defaultSearch()), query: q, collapsed: [], scrollTop: 0 } } : {};
          apply(T.activate(T.updateTab(s, reuse.id, patch), reuse.id));
          return;
        }
      }
      const search: T.SearchTabState = { ...defaultSearch(), ...opts?.state, query: q, scrollTop: 0 };
      apply(T.openTab(s, T.makeTab("search", { search }), !!opts?.background).state);
    },

    openLibrary: () => apply(T.openSingleton(state(), "library").state),

    openNew: (initial) => {
      const draftId = useDrafts.getState().createNew(initial);
      apply(T.openTab(state(), T.makeTab("new", { draftId, editing: true })).state);
    },

    update: (id, patch) => apply(T.updateTab(state(), id, patch)),
    setActiveFile: (id, file) => apply(T.recordFile(state(), id, file)),
    setFileView: (id, file, view) =>
      apply(T.updateTab(state(), id, (t) => ({ files: { ...t.files, [file]: { ...t.files[file], ...view } } }))),
    promote: (id) => apply(T.promote(state(), id)),

    close: async (id) => {
      const tab = get().tabs.find((t) => t.id === id);
      if (!tab) return true;
      if (tab.kind === "library") return false; // always open
      const drafts = useDrafts.getState();
      const d = tab.draftId ? drafts.drafts[tab.draftId] : undefined;
      if (d) {
        if (isDraftDirty(d)) {
          if (tab.pinned === false && get().activeId !== id) apply(T.activate(state(), id));
          const choice = await askChoice({
            title: "Save changes before closing?",
            description:
              d.kind === "new"
                ? "This new gist hasn't been created on GitHub yet."
                : "This gist has edits that haven't been saved to GitHub.",
            choices: [
              { id: "save", label: d.kind === "new" ? "Create on GitHub" : "Save to GitHub" },
              { id: "keep", label: "Keep draft and close", variant: "outline" },
              { id: "discard", label: "Discard…", variant: "ghost" },
              { id: "cancel", label: "Cancel", variant: "ghost" },
            ],
          });
          if (!choice || choice === "cancel") return false;
          if (choice === "save") {
            const r = await publishDraft(d.id);
            if (r.status !== "ok") {
              // Busy, conflict, invalid or failed: keep the tab and the draft.
              apply(T.activate(state(), id));
              return false;
            }
          } else if (choice === "keep") {
            const ok = await drafts.flush(d.id);
            if (!ok) {
              toast.error("The draft couldn't be saved locally", {
                description: "The tab was kept open so nothing is lost. " + (useDrafts.getState().drafts[d.id]?.error ?? ""),
              });
              return false;
            }
            toast.success("Draft kept", { description: "Reopen it from Unsaved drafts in the explorer." });
          } else {
            const sure = await confirmAction({
              title: "Discard your changes?",
              description: "Your unsaved edits will be permanently deleted from this PC.",
              confirmLabel: "Discard changes",
              destructive: true,
            });
            if (!sure) return false;
            try {
              await drafts.remove(d.id);
            } catch (e) {
              toast.error("Couldn't delete the draft", { description: toAppError(e).message });
              return false;
            }
          }
        } else if (d.savedRevision > 0) {
          // Persisted but reverted to the original: nothing to keep.
          try {
            await drafts.remove(d.id);
          } catch {
            /* harmless: an unchanged draft */
          }
        } else drafts.forget(d.id);
      }
      apply(T.closeTabs(state(), [id]));
      return true;
    },

    closeMany: (which, refId) => {
      const { close, kept } = T.bulkCloseIds(state(), which, refId, tabIsDirty);
      for (const id of close) {
        const t = get().tabs.find((x) => x.id === id);
        if (t?.draftId) useDrafts.getState().forget(t.draftId);
      }
      apply(T.closeTabs(state(), close));
      if (kept.length) toast.info(`${kept.length} tab${kept.length > 1 ? "s" : ""} with unsaved changes kept open`);
    },

    forgetGist: (gistId) => apply(T.forgetGist(state(), gistId)),
    pin: (id, pinned) => apply(T.setPinned(state(), id, pinned)),
    move: (id, toIndex) => apply(T.moveTab(state(), id, toIndex)),
    reopen: () => {
      let s = state();
      const [first, ...rest] = s.closed;
      if (!first) return;
      // A closed gist tab may point to a gist deleted since (here or on GitHub):
      // skip it rather than resurrecting an "Unavailable gist" tab.
      const known = queryClient.getQueryData<GistSummary[]>(qk.gists);
      if (first.kind === "gist" && first.gistId && known && !known.some((g) => g.id === first.gistId) && !first.draftId) {
        apply({ ...s, closed: rest });
        return get().reopen();
      }
      // A closed tab may reference a draft that was published or discarded since.
      if (first.draftId && !useDrafts.getState().drafts[first.draftId]) {
        if (first.kind === "new") {
          apply({ ...s, closed: rest });
          return get().reopen();
        }
        s = { ...s, closed: [{ ...first, draftId: undefined, editing: false }, ...rest] };
      }
      apply(T.reopenClosed(s));
    },
    cycle: (delta) => apply(T.cycle(state(), delta)),
    activateIndex: (i) => apply(T.activateIndex(state(), i)),
    back: () => apply(T.go(state(), -1).state),
    forward: () => apply(T.go(state(), 1).state),
    openDraft: (draftId, gistId) => {
      let s = state();
      const existing = s.tabs.find((t) => t.draftId === draftId) ?? (gistId ? s.tabs.find((t) => t.kind === "gist" && t.gistId === gistId) : undefined);
      if (existing) {
        apply(T.activate(T.updateTab(s, existing.id, { draftId, editing: true, preview: false }), existing.id));
        return;
      }
      s = T.openTab(s, T.makeTab(gistId ? "gist" : "new", { gistId: gistId ?? undefined, draftId, editing: true })).state;
      apply(s);
    },

    attachDraft: (tabId, draftId, editing) =>
      apply(T.updateTab(state(), tabId, { draftId, editing, ...(editing ? { preview: false } : {}) })),
  };
});

// ------------------------------------------------------------ persistence

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let lastSaved = "";

export function workspaceJson(): string {
  const w = useWorkspace.getState();
  return JSON.stringify({ tabs: T.serialize(w), explorer: useExplorer.getState().persisted() });
}

export async function saveWorkspaceNow(): Promise<void> {
  if (saveTimer) clearTimeout(saveTimer);
  if (!useWorkspace.getState().hydrated) return;
  const json = workspaceJson();
  if (json === lastSaved) return;
  try {
    await api.saveWorkspace(json);
    lastSaved = json;
  } catch {
    /* retried on the next change */
  }
}

export function startWorkspacePersistence(): () => void {
  const schedule = () => {
    if (!useWorkspace.getState().hydrated) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void saveWorkspaceNow(), 800);
  };
  const a = useWorkspace.subscribe(schedule);
  const b = useExplorer.subscribe(schedule);
  return () => {
    a();
    b();
    if (saveTimer) clearTimeout(saveTimer);
  };
}

export const activeTab = () => {
  const w = useWorkspace.getState();
  return w.tabs.find((t) => t.id === w.activeId);
};
