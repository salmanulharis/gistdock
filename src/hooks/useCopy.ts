import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/ipc";
import type { CopyMode, GistSummary } from "@/lib/types";
import { queryClient, qk, reportError } from "./queries";

/** Bumps local usage stats optimistically so counters update instantly. */
function bumpCopy(id: string) {
  queryClient.setQueryData<GistSummary[]>(qk.gists, (old) =>
    old?.map((g) => (g.id === id ? { ...g, copyCount: g.copyCount + 1, lastCopiedAt: new Date().toISOString() } : g)),
  );
}

export interface CopyOpts {
  /** Show a toast (for keyboard/palette copies where no button gives feedback). */
  toast?: boolean;
}

/**
 * Performs a copy through the backend (which guarantees complete content and
 * writes to the native clipboard). `copied` flips true for 1.4s for inline feedback.
 */
export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(async (id: string, mode: CopyMode, filename?: string | null, opts: CopyOpts = {}) => {
    setBusy(true);
    try {
      const r = await api.copyGist(id, mode, filename);
      bumpCopy(id);
      const key = `${mode}:${filename ?? ""}`;
      setCopied(key);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(null), 1400);
      if (opts.toast) {
        toast.success("Copied!", {
          description: mode.endsWith("url") || mode === "embed" ? r.label : `${r.label} · ${r.lines.toLocaleString()} lines`,
          duration: 1600,
        });
      }
      return true;
    } catch (e) {
      reportError(e, "Copy failed");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  return { copy, copied, busy, isCopied: (mode: CopyMode, filename?: string | null) => copied === `${mode}:${filename ?? ""}` };
}

/** Copies arbitrary text (selected lines, comments) via the native clipboard. */
/** Copies text exactly as given; resolves to whether it worked (errors are reported here). */
export async function copyText(text: string, gistId?: string, label = "Copied!"): Promise<boolean> {
  try {
    await api.copyText(text, gistId);
    if (gistId) bumpCopy(gistId);
    toast.success(label, { duration: 1400 });
    return true;
  } catch (e) {
    reportError(e, "Copy failed");
    return false;
  }
}
