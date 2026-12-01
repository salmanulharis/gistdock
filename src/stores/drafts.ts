// Unsaved edits ("drafts"), persisted to the local database.
//
// Honesty rules:
//  * `savedRevision` only advances when the backend confirms the write was
//    committed (save_draft resolves after the SQLite commit, synchronous=FULL);
//  * the UI says "Draft saved locally" only when savedRevision === revision;
//  * failures are kept visible and retried — nothing is silently dropped;
//  * a draft is deleted only after GitHub confirms a save, or on explicit,
//    confirmed Discard.
import { create } from "zustand";
import { api, toAppError } from "@/lib/ipc";
import { draftFromDetail, draftId, isDraftDirty, newDraft, type DraftData } from "@/lib/draft";
import type { GistDetail } from "@/lib/types";

export interface Draft extends DraftData {
  id: string;
  revision: number;
  savedRevision: number;
  saveState: "idle" | "saving" | "saved" | "error";
  savedAt: string | null;
  error: string | null;
  /** True while a GitHub save is in flight (editor is read-only then). */
  publishing: boolean;
}

interface DraftsStore {
  drafts: Record<string, Draft>;
  /** Drafts restored from disk at startup (for the recovery notice). */
  recovered: { count: number; latest: string | null } | null;
  hydrate: () => Promise<Draft[]>;
  createEdit: (detail: GistDetail) => string;
  createNew: (initial?: { filename: string; content: string }[]) => string;
  update: (id: string, fn: (d: DraftData) => DraftData) => void;
  setPublishing: (id: string, v: boolean) => void;
  flush: (id: string) => Promise<boolean>;
  flushAll: () => Promise<boolean>;
  /** Removes the persisted draft (only call after GitHub confirmed, or on confirmed discard). */
  remove: (id: string, opts?: { maxRevision?: number }) => Promise<void>;
  /** Forget an in-memory draft that was never persisted and has no changes. */
  forget: (id: string) => void;
  clearRecovered: () => void;
  /** Drops in-memory drafts (after they were flushed) when the account changes. */
  reset: () => void;
}

const DEBOUNCE_MS = 750;
const RETRY_MS = 5000;
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const inflight = new Map<string, Promise<void>>();

function payloadOf(d: Draft): string {
  const data: DraftData = {
    kind: d.kind,
    gistId: d.gistId,
    baseUpdatedAt: d.baseUpdatedAt,
    description: d.description,
    baseDescription: d.baseDescription,
    isPublic: d.isPublic,
    files: d.files,
    createdAt: d.createdAt,
  };
  return JSON.stringify(data);
}

function wrap(id: string, data: DraftData, persisted = false, revision = 0, savedAt: string | null = null): Draft {
  return {
    ...data,
    id,
    revision,
    savedRevision: persisted ? revision : 0,
    saveState: persisted ? "saved" : "idle",
    savedAt,
    error: null,
    publishing: false,
  };
}

export const useDrafts = create<DraftsStore>((set, get) => {
  const patch = (id: string, p: Partial<Draft>) =>
    set((s) => (s.drafts[id] ? { drafts: { ...s.drafts, [id]: { ...s.drafts[id], ...p } } } : s));

  async function write(id: string): Promise<void> {
    const d = get().drafts[id];
    if (!d) return;
    const rev = d.revision;
    patch(id, { saveState: "saving" });
    try {
      const r = await api.saveDraft({ id, gistId: d.gistId, baseUpdatedAt: d.baseUpdatedAt, payload: payloadOf(d), revision: rev });
      const cur = get().drafts[id];
      if (!cur) return;
      // `applied=false` means an equal-or-newer revision is already on disk.
      const savedRevision = Math.max(cur.savedRevision, rev);
      patch(id, {
        savedRevision,
        savedAt: r.applied ? r.savedAt : cur.savedAt ?? r.savedAt,
        saveState: savedRevision >= cur.revision ? "saved" : "saving",
        error: null,
      });
      if (savedRevision < cur.revision) schedule(id, 0);
    } catch (e) {
      patch(id, { saveState: "error", error: toAppError(e).message });
      schedule(id, RETRY_MS);
    }
  }

  function run(id: string): Promise<void> {
    const prev = inflight.get(id) ?? Promise.resolve();
    const next = prev.then(() => write(id));
    inflight.set(id, next);
    next.finally(() => inflight.get(id) === next && inflight.delete(id));
    return next;
  }

  function schedule(id: string, ms = DEBOUNCE_MS) {
    const t = timers.get(id);
    if (t) clearTimeout(t);
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        void run(id);
      }, ms),
    );
  }

  return {
    drafts: {},
    recovered: null,

    hydrate: async () => {
      const records = await api.listDrafts();
      const drafts: Record<string, Draft> = {};
      let latest: string | null = null;
      for (const r of records) {
        try {
          const data = JSON.parse(r.payload) as DraftData;
          if (!data || !Array.isArray(data.files)) continue;
          drafts[r.id] = wrap(r.id, data, true, r.revision, r.updatedAt);
          if (!latest || r.updatedAt > latest) latest = r.updatedAt;
        } catch {
          // Keep unreadable payloads on disk untouched; never delete user data.
        }
      }
      set({ drafts, recovered: Object.keys(drafts).length ? { count: Object.keys(drafts).length, latest } : null });
      return Object.values(drafts);
    },

    createEdit: (detail) => {
      const existing = Object.values(get().drafts).find((d) => d.kind === "edit" && d.gistId === detail.summary.id);
      if (existing) return existing.id;
      const id = draftId();
      set((s) => ({ drafts: { ...s.drafts, [id]: wrap(id, draftFromDetail(detail)) } }));
      return id;
    },

    createNew: (initial) => {
      const id = draftId();
      const d = wrap(id, newDraft(initial));
      set((s) => ({ drafts: { ...s.drafts, [id]: d } }));
      if (initial?.length) {
        // Prefilled content is user data: persist right away.
        set((s) => ({ drafts: { ...s.drafts, [id]: { ...s.drafts[id], revision: 1 } } }));
        schedule(id, 0);
      }
      return id;
    },

    update: (id, fn) => {
      const d = get().drafts[id];
      if (!d || d.publishing) return;
      const data = fn(d);
      const next: Draft = { ...d, ...data, revision: d.revision + 1 };
      set((s) => ({ drafts: { ...s.drafts, [id]: next } }));
      schedule(id);
    },

    setPublishing: (id, v) => patch(id, { publishing: v }),

    flush: async (id) => {
      const d = get().drafts[id];
      if (!d) return true;
      const t = timers.get(id);
      if (t) {
        clearTimeout(t);
        timers.delete(id);
      }
      if (d.revision > d.savedRevision && (d.revision > 0 || isDraftDirty(d))) await run(id);
      else await (inflight.get(id) ?? Promise.resolve());
      const after = get().drafts[id];
      return !after || after.savedRevision >= after.revision;
    },

    flushAll: async () => {
      const ids = Object.keys(get().drafts);
      const results = await Promise.all(ids.map((id) => get().flush(id)));
      return results.every(Boolean);
    },

    remove: async (id, opts) => {
      const t = timers.get(id);
      if (t) {
        clearTimeout(t);
        timers.delete(id);
      }
      await (inflight.get(id) ?? Promise.resolve());
      const d = get().drafts[id];
      if (d && d.savedRevision > 0) {
        // Throws on failure: the caller keeps the draft and tells the user.
        await api.deleteDraft(id, opts?.maxRevision);
      }
      set((s) => {
        const { [id]: _gone, ...rest } = s.drafts;
        return { drafts: rest };
      });
    },

    forget: (id) => {
      const d = get().drafts[id];
      if (!d || d.savedRevision > 0 || isDraftDirty(d)) return;
      set((s) => {
        const { [id]: _gone, ...rest } = s.drafts;
        return { drafts: rest };
      });
    },

    clearRecovered: () => set({ recovered: null }),

    reset: () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      set({ drafts: {}, recovered: null });
    },
  };
});

export type DraftStatus =
  | { kind: "clean" }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "saved"; at: string }
  | { kind: "error"; message: string };

/** What the UI may truthfully say about a draft's local persistence. */
export function draftStatus(d: Draft | undefined): DraftStatus {
  if (!d || !isDraftDirty(d)) return { kind: "clean" };
  if (d.saveState === "error") return { kind: "error", message: d.error ?? "unknown error" };
  if (d.savedRevision >= d.revision && d.savedAt) return { kind: "saved", at: d.savedAt };
  if (d.saveState === "saving") return { kind: "saving" };
  return { kind: "pending" };
}

export function isDraftUnsaved(d: Draft | undefined): boolean {
  return !!d && isDraftDirty(d);
}
