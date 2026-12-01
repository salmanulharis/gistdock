import * as React from "react";
import { Loader2Icon, SearchIcon, SearchXIcon } from "lucide-react";
import { DEFAULT_FILTERS } from "@/lib/gist";
import type { SearchTabState, Tab } from "@/lib/tabs";
import { useCollections, useGists } from "@/hooks/queries";
import { useWorkspace } from "@/stores/workspace";
import { useIndexStats } from "@/components/shell/Chrome";
import { EmptyState } from "@/components/common";
import { FilterChips, FilterPopover } from "@/components/FilterControls";
import { IndexNotice, SearchResults, SearchStatus, SearchToggles, useSearchData, WithinSwitch, type SearchResultsHandle, type SearchState } from "@/components/search/SearchCore";

const defaultState = (): SearchTabState => ({ query: "", filters: { ...DEFAULT_FILTERS }, matchCase: false, wholeWord: false, collapsed: [], scrollTop: 0, within: "all" });

/** A Search tab: one independent search context (several can stay open). */
export function SearchTab({ tab }: { tab: Tab }) {
  const raw = tab.search ?? defaultState();
  const st: SearchState = { ...raw, within: raw.within ?? "all" };
  const setSt = React.useCallback(
    (p: Partial<SearchState>) => useWorkspace.getState().update(tab.id, (t) => ({ search: { ...(t.search ?? defaultState()), ...p } })),
    [tab.id],
  );
  const { data: gists } = useGists();
  const { data: collections } = useCollections();
  const { refetch: refetchIndex } = useIndexStats();
  const data = useSearchData(st, gists);
  const [q, setQ] = React.useState(st.query);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const results = React.useRef<SearchResultsHandle>(null);

  React.useEffect(() => {
    setQ(st.query);
    inputRef.current?.focus();
  }, [tab.id]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (st.query !== q && document.activeElement !== inputRef.current) setQ(st.query);
  }, [st.query]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-2.5 border-b px-7 pt-[22px] pb-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-9 w-[min(440px,100%)] items-center gap-2 rounded-md bg-background pr-1 pl-[11px] shadow-[inset_0_0_0_1px_var(--input)] focus-within:shadow-[inset_0_0_0_1px_var(--primary),0_0_0_3px_var(--selection)]">
            <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              ref={inputRef}
              value={q}
              spellCheck={false}
              onChange={(e) => {
                const val = e.target.value;
                setQ(val);
                setSt({ query: val });
              }}
              onKeyDown={(e) => results.current?.onKey(e, true)}
              placeholder="Search all gists  (lang:sql tag:wp is:secret)"
              aria-label="Search all gists"
              aria-controls="search-results"
              className="h-full min-w-0 flex-1 bg-transparent text-[14.5px] outline-none placeholder:text-muted-foreground"
            />
            {data.fetching && <Loader2Icon className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
            <SearchToggles st={st} setSt={setSt} />
          </label>
          <WithinSwitch value={st.within} onChange={(within) => setSt({ within })} />
          <FilterPopover
            filters={st.filters}
            onChange={(p) => setSt({ filters: { ...st.filters, ...p } })}
            onReset={() => setSt({ filters: { ...DEFAULT_FILTERS, sort: st.filters.sort, sortDir: st.filters.sortDir } })}
            gists={gists ?? []}
            collections={collections ?? []}
          />
          <div className="flex-1" />
          <SearchStatus data={data} within={st.within} />
        </div>
        <FilterChips filters={st.filters} onChange={(p) => setSt({ filters: { ...st.filters, ...p } })} collections={collections ?? []} />
      </div>
      <IndexNotice
        onCached={() => {
          refetchIndex();
          data.refetch();
        }}
      />
      <SearchResults
        ref={results}
        st={st}
        setSt={setSt}
        data={data}
        restoreKey={tab.id}
        empty={
          <EmptyState
            icon={SearchIcon}
            title="Search all your gists"
            description="Descriptions, filenames, languages, tags, collections and cached file contents. Use lang:, tag:, ext:, file: and is: qualifiers. Nothing is sent to GitHub."
          />
        }
        noMatches={<EmptyState icon={SearchXIcon} title="No matches" description="Try different words or fewer filters." />}
      />
    </div>
  );
}
