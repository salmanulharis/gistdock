// Saving a draft to GitHub (create or update). The draft is deleted only after
// GitHub confirms the save; on any failure it stays intact.
import { toast } from "sonner";
import { create } from "zustand";
import { api, toAppError } from "@/lib/ipc";
import { buildCreateInput, buildEditInput, validateDraft } from "@/lib/draft";
import type { GistDetail } from "@/lib/types";
import { invalidateLocal, queryClient, qk, reportError } from "@/hooks/queries";
import { useDrafts } from "./drafts";

export type PublishResult =
  | { status: "ok"; detail: GistDetail }
  | { status: "conflict" }
  | { status: "deleted" }
  | { status: "invalid"; message: string; key?: string }
  | { status: "busy" }
  | { status: "error"; message: string };

/** Per-draft UI flags that must not be persisted. */
export const usePublishState = create<{ conflict: Record<string, boolean>; deleted: Record<string, boolean>; set: (id: string, k: "conflict" | "deleted", v: boolean) => void }>((set) => ({
  conflict: {},
  deleted: {},
  set: (id, k, v) => set((s) => ({ [k]: { ...s[k], [id]: v } }) as never),
}));

let onPublished: ((draftId: string, detail: GistDetail, wasNew: boolean) => void) | null = null;
export function setPublishedHandler(fn: typeof onPublished) {
  onPublished = fn;
}

export async function publishDraft(id: string, opts: { force?: boolean; asNew?: boolean } = {}): Promise<PublishResult> {
  const store = useDrafts.getState();
  const d = store.drafts[id];
  if (!d) return { status: "error", message: "Draft not found" };
  if (d.publishing) {
    toast.info("Already saving to GitHub…");
    return { status: "busy" };
  }
  const asNew = d.kind === "new" || !!opts.asNew;
  const draftForCheck = asNew ? { ...d, kind: "new" as const, files: d.files.map((f) => ({ ...f, locked: false })) } : d;
  const issue = validateDraft(draftForCheck);
  if (issue) {
    toast.error(issue.message);
    return { status: "invalid", message: issue.message, key: issue.key };
  }
  // Lock editing first so the content we send is exactly what we later delete,
  // then make sure that content is safely on disk before talking to GitHub.
  store.setPublishing(id, true);
  await store.flush(id);
  const locked = useDrafts.getState().drafts[id] ?? d;
  const revision = locked.revision;
  try {
    const detail = asNew
      ? await api.createGist(
          buildCreateInput({
            ...locked,
            // Recreating a deleted gist never silently publishes it.
            isPublic: locked.kind === "new" ? locked.isPublic : false,
            files: locked.files.filter((f) => !f.locked || f.content),
          }),
        )
      : await api.updateGist(locked.gistId!, { ...buildEditInput(locked), baseUpdatedAt: locked.baseUpdatedAt ?? "", force: !!opts.force });
    queryClient.setQueryData(qk.gist(detail.summary.id, detail.summary.updatedAt), detail);
    invalidateLocal();
    usePublishState.getState().set(id, "conflict", false);
    usePublishState.getState().set(id, "deleted", false);
    try {
      await useDrafts.getState().remove(id, { maxRevision: revision });
    } catch (e) {
      // Saved on GitHub but the local copy couldn't be removed: harmless, but say so.
      toast.warning("Saved to GitHub, but the local draft couldn't be cleaned up", { description: toAppError(e).message });
    }
    toast.success(asNew ? (detail.summary.public ? "Public gist created" : "Secret gist created") : "Saved to GitHub");
    onPublished?.(id, detail, asNew);
    return { status: "ok", detail };
  } catch (e) {
    const err = toAppError(e);
    useDrafts.getState().setPublishing(id, false);
    if (err.kind === "conflict") {
      usePublishState.getState().set(id, "conflict", true);
      return { status: "conflict" };
    }
    if (err.kind === "not_found" && !asNew) {
      usePublishState.getState().set(id, "deleted", true);
      return { status: "deleted" };
    }
    reportError(err, asNew ? "Could not create the gist" : "Could not save to GitHub");
    return { status: "error", message: err.message };
  } finally {
    if (useDrafts.getState().drafts[id]) useDrafts.getState().setPublishing(id, false);
  }
}
