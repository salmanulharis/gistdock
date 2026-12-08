import { useEffect, useMemo } from "react";
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { toast } from "sonner";
import { api, AppError, isTauri, toAppError } from "@/lib/ipc";
import type { GistSummary, SyncInfo, SyncStatus } from "@/lib/types";
import { useUi } from "@/stores/ui";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => {
        const k = (err as AppError)?.kind;
        if (["not_found", "forbidden", "auth_expired", "not_signed_in", "rate_limited", "offline", "validation"].includes(k))
          return false;
        return count < 1;
      },
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

export const qk = {
  auth: ["auth"] as const,
  appInfo: ["appInfo"] as const,
  gists: ["gists"] as const,
  gist: (id: string, updatedAt?: string) => ["gist", id, updatedAt ?? ""] as const,
  comments: (id: string) => ["comments", id] as const,
  forks: (id: string) => ["forks", id] as const,
  revision: (id: string, sha: string) => ["revision", id, sha] as const,
  collections: ["collections"] as const,
  tags: ["tags"] as const,
  activity: ["activity"] as const,
  sync: ["sync"] as const,
  cacheStats: ["cacheStats"] as const,
  contentSearch: (q: string) => ["contentSearch", q] as const,
};

/** Shows an error toast; offers re-authentication for expired sessions. */
export function reportError(e: unknown, prefix?: string) {
  const err = toAppError(e);
  if (err.kind === "cancelled") return;
  if (err.kind === "auth_expired" || err.kind === "not_signed_in") {
    queryClient.invalidateQueries({ queryKey: qk.auth });
    toast.error("Your GitHub session has expired", {
      description: "Reconnect to continue. Your local data is kept.",
      action: { label: "Reconnect", onClick: () => useUi.getState().setReconnectOpen(true) },
    });
    return;
  }
  toast.error(prefix ?? (err.kind === "offline" ? "You're offline" : "Something went wrong"), {
    description: err.message,
  });
}

// ------------------------------------------------------------- queries

export function useAuth() {
  return useQuery({ queryKey: qk.auth, queryFn: api.authStatus, staleTime: Infinity });
}

export function useAppInfo() {
  return useQuery({ queryKey: qk.appInfo, queryFn: api.appInfo, staleTime: Infinity });
}

export function useGists() {
  return useQuery({ queryKey: qk.gists, queryFn: api.listGists, staleTime: Infinity });
}

export function useGistMap() {
  const { data } = useGists();
  return useMemo(() => new Map((data ?? []).map((g) => [g.id, g])), [data]);
}

export function useGistDetail(g: Pick<GistSummary, "id" | "updatedAt"> | null | undefined, enabled = true) {
  return useQuery({
    queryKey: qk.gist(g?.id ?? "", g?.updatedAt),
    queryFn: () => api.getGist(g!.id),
    enabled: !!g && enabled,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
  });
}

export function useCollections() {
  return useQuery({ queryKey: qk.collections, queryFn: api.listCollections, staleTime: Infinity });
}

export function useTags() {
  return useQuery({ queryKey: qk.tags, queryFn: api.listTags, staleTime: Infinity });
}

export function useActivity() {
  return useQuery({ queryKey: qk.activity, queryFn: () => api.listActivity(500), staleTime: 10_000 });
}

export function useSync() {
  return useQuery({ queryKey: qk.sync, queryFn: api.syncStatus, staleTime: Infinity });
}

export function useContentSearch(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: qk.contentSearch(q),
    queryFn: () => api.searchContent(q),
    enabled: q.length >= 3,
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  });
}

// ----------------------------------------------------------- mutations

export function invalidateLocal() {
  queryClient.invalidateQueries({ queryKey: qk.gists });
  queryClient.invalidateQueries({ queryKey: qk.collections });
  queryClient.invalidateQueries({ queryKey: qk.tags });
  queryClient.invalidateQueries({ queryKey: qk.activity });
}

export function useSyncNow() {
  return useMutation({
    mutationFn: (full: boolean) => api.syncNow(full),
    onSuccess: (info) => {
      queryClient.setQueryData(qk.sync, info);
      if (info.status.state === "offline") toast.warning("You're offline", { description: "Showing cached gists." });
      else if (info.status.state === "rate_limited")
        toast.warning("GitHub rate limit reached", { description: info.status.lastError ?? undefined });
    },
    onError: (e) => reportError(e, "Sync failed"),
  });
}

export function useStar() {
  return useMutation({
    mutationFn: ({ id, starred }: { id: string; starred: boolean }) => api.starGist(id, starred),
    onMutate: async ({ id, starred }) => {
      queryClient.setQueryData<GistSummary[]>(qk.gists, (old) =>
        old?.map((g) => (g.id === id ? { ...g, isStarred: starred } : g)),
      );
    },
    onError: (e) => {
      invalidateLocal();
      reportError(e, "Could not update star");
    },
    onSuccess: (_d, { starred }) => toast.success(starred ? "Starred on GitHub" : "Removed star"),
  });
}

export function useFavorite() {
  return useMutation({
    mutationFn: ({ id, favorite }: { id: string; favorite: boolean }) => api.setFavorite(id, favorite),
    onMutate: ({ id, favorite }) => {
      queryClient.setQueryData<GistSummary[]>(qk.gists, (old) =>
        old?.map((g) => (g.id === id ? { ...g, favorite, pinnedAt: favorite ? new Date().toISOString() : null } : g)),
      );
    },
    onError: (e) => {
      invalidateLocal();
      reportError(e);
    },
  });
}

export function useDeleteGist() {
  return useMutation({
    mutationFn: (id: string) => api.deleteGist(id),
    onSuccess: (_d, id) => {
      queryClient.setQueryData<GistSummary[]>(qk.gists, (old) => old?.filter((g) => g.id !== id));
      // Close tabs showing the deleted gist (they hold no unsaved work: edits use drafts).
      import("@/stores/workspace").then(({ useWorkspace }) => {
        const ws = useWorkspace.getState();
        const tab = ws.tabs.find((t) => t.kind === "gist" && t.gistId === id && !t.draftId);
        // Closing pushes the tab onto the reopen history; forget it afterwards so
        // Ctrl+Shift+T cannot resurrect a deleted gist.
        void (tab ? ws.close(tab.id) : Promise.resolve()).then(() => useWorkspace.getState().forgetGist(id));
      });
      toast.success("Gist deleted");
    },
    onError: (e) => reportError(e, "Could not delete gist"),
  });
}

// ------------------------------------------------------- event bridge

/** Wires backend events (sync progress, data/auth changes) into the query cache. */
export function useBackendEvents(onCommand?: (cmd: string) => void) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!isTauri()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unlisten: Promise<() => void>[] = [
      listen<SyncStatus>("sync://status", (e) => {
        qc.setQueryData<SyncInfo | undefined>(qk.sync, (old) =>
          old ? { ...old, status: e.payload } : { status: e.payload, rateLimit: { remaining: -1, limit: -1, resetEpoch: 0 } },
        );
      }),
      listen("data://changed", () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          invalidateLocal();
          qc.invalidateQueries({ queryKey: qk.cacheStats });
          // Sync and content prefetch change the search index coverage.
          qc.invalidateQueries({ queryKey: ["indexStats"] });
          // ...and what an active filter or Library search matches by content.
          qc.invalidateQueries({ queryKey: ["contentSearch"] });
          qc.invalidateQueries({ queryKey: ["contentSearchFull"] });
        }, 120);
      }),
      listen("auth://changed", () => {
        qc.invalidateQueries({ queryKey: qk.auth });
        qc.invalidateQueries({ queryKey: qk.gists });
        qc.invalidateQueries({ queryKey: ["indexStats"] });
      }),
      listen<string>("app://command", (e) => onCommand?.(e.payload)),
    ];
    return () => {
      if (timer) clearTimeout(timer);
      unlisten.forEach((p) => p.then((f) => f()));
    };
  }, [qc, onCommand]);
}
