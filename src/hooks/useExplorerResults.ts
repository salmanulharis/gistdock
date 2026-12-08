import * as React from "react";
import { applyFilters, collectionMembers, parseQuery, pinnedFirst, sortGists } from "@/lib/gist";
import type { ContentHit, GistSummary } from "@/lib/types";
import { useExplorer, type Scope } from "@/stores/explorer";
import { useCollections, useContentSearch, useGists } from "./queries";

export function scopeGists(all: GistSummary[], scope: Scope, collections: ReturnType<typeof useCollections>["data"]): GistSummary[] {
  switch (scope) {
    case "mine":
      return all.filter((g) => g.isMine);
    case "starred":
      return all.filter((g) => g.isStarred);
    case "favorites":
      return all.filter((g) => g.favorite);
    case "recent":
      return all.filter((g) => g.lastViewedAt);
    case "copied":
      return all.filter((g) => g.copyCount > 0);
    default: {
      const id = Number(scope.split(":")[1]);
      const c = collections?.find((x) => x.id === id);
      return c ? collectionMembers(c, all) : [];
    }
  }
}

/**
 * Filtered + sorted gists for the explorer's current scope (shared with the
 * Library). `withQuery: false` ignores the sidebar's filter text (the Library
 * has its own search), keeping the shared sort and filters.
 */
export function useExplorerResults({ withQuery = true }: { withQuery?: boolean } = {}) {
  const { data: gists, isLoading } = useGists();
  const { data: collections } = useCollections();
  const scope = useExplorer((s) => s.scope);
  const scopeState = useExplorer((s) => s.scopeState());
  const ss = React.useMemo(
    () => (withQuery || !scopeState.filters.query ? scopeState : { ...scopeState, filters: { ...scopeState.filters, query: "" } }),
    [scopeState, withQuery],
  );
  const pq = React.useMemo(() => parseQuery(ss.filters.query), [ss.filters.query]);
  // Debounce only the IPC content search; metadata filtering is synchronous.
  const [contentText, setContentText] = React.useState(pq.text);
  React.useEffect(() => {
    const t = setTimeout(() => setContentText(pq.text), 200);
    return () => clearTimeout(t);
  }, [pq.text]);
  const content = useContentSearch(contentText);
  const hits = React.useMemo(() => {
    const m = new Map<string, ContentHit>();
    if (pq.text.length >= 3 && contentText === pq.text) for (const h of content.data ?? []) if (!m.has(h.gistId)) m.set(h.gistId, h);
    return m;
  }, [content.data, pq.text, contentText]);
  const colNames = React.useMemo(() => new Map((collections ?? []).map((c) => [c.id, c.name])), [collections]);
  const scoped = React.useMemo(() => scopeGists(gists ?? [], scope, collections), [gists, scope, collections]);
  const results = React.useMemo(() => {
    const filtered = applyFilters(scoped, ss.filters, new Set(hits.keys()), colNames, Date.now(), collections ?? []);
    if (scope === "recent") return [...filtered].sort((a, b) => Date.parse(b.lastViewedAt ?? "") - Date.parse(a.lastViewedAt ?? ""));
    if (scope === "copied") return sortGists(filtered, "copied", "desc");
    const sorted = sortGists(filtered, ss.filters.sort, ss.filters.sortDir);
    return scope === "mine" ? pinnedFirst(sorted) : sorted;
  }, [scoped, ss.filters, hits, colNames, scope, collections]);
  return { scope, scopeState: ss, scoped, results, hits, isLoading, contentFetching: content.isFetching && pq.text.length >= 3, collections: collections ?? [] };
}
