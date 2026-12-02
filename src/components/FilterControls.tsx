import * as React from "react";
import { FilterIcon, SlidersHorizontalIcon, XIcon } from "lucide-react";
import { activeFilterCount, gistLanguages, type DateRange, type Filters } from "@/lib/gist";
import type { Collection, GistSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LanguageDot } from "./common";
import { Button } from "./ui/button";
import { Checkbox, Popover, PopoverContent, PopoverTrigger, Select } from "./ui/misc";

export const RANGES: { value: DateRange; label: string }[] = [
  { value: "any", label: "Any time" },
  { value: "7d", label: "Past week" },
  { value: "30d", label: "Past month" },
  { value: "90d", label: "Past 3 months" },
  { value: "365d", label: "Past year" },
];

const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

/** Filter editor shared by the Explorer, Browse and Search tabs. */
export function FilterPopover({
  filters,
  onChange,
  onReset,
  gists,
  collections,
  compact,
  inline,
  sliders,
  before,
}: {
  filters: Filters;
  onChange: (p: Partial<Filters>) => void;
  onReset: () => void;
  gists: GistSummary[];
  collections: Collection[];
  compact?: boolean;
  /** Borderless icon trigger for use inside an input field. */
  inline?: boolean;
  /** One "Sort and filter" icon button (the gist sidebar); `before` adds sort and group controls on top. */
  sliders?: boolean;
  before?: React.ReactNode;
}) {
  const n = activeFilterCount(filters);
  const langs = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const g of gists) for (const l of gistLanguages(g)) m.set(l, (m.get(l) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [gists]);
  const tags = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const g of gists) for (const t of g.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [gists]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        {sliders ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={n > 0 ? `Sort and filter (${n} filter${n === 1 ? "" : "s"} on)` : "Sort and filter"}
            title="Sort and filter"
            className={cn("relative shrink-0 text-muted-foreground", n > 0 && "text-primary")}
          >
            <SlidersHorizontalIcon />
            {n > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-3.5 rounded-full bg-primary px-[3px] text-[9px] leading-3.5 text-primary-foreground">{n}</span>}
          </Button>
        ) : inline ? (
          <Button variant="ghost" size="icon-xs" aria-label="Filters" className={cn("relative text-muted-foreground", n > 0 && "text-primary")}>
            <FilterIcon />
            {n > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-3.5 rounded-full bg-primary px-[3px] text-[9px] leading-3.5 text-primary-foreground">{n}</span>}
          </Button>
        ) : (
          <Button variant="outline" size={compact ? "icon-sm" : "sm"} aria-label="Filters" className={cn(n > 0 && "border-primary/40 text-primary")}>
            <FilterIcon />
            {!compact && "Filters"}
            {n > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] leading-4 text-primary-foreground">{n}</span>}
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-3" align="end">
        {before}
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold">Filters</span>
          <Button variant="ghost" size="sm" onClick={onReset} disabled={n === 0}>
            Reset
          </Button>
        </div>
        <div className="space-y-1.5">
          <div className="text-[12px] font-semibold text-muted-foreground">Visibility</div>
          <div className="flex rounded-md border p-0.5" role="radiogroup" aria-label="Visibility">
            {(["all", "public", "secret"] as const).map((v) => (
              <button
                key={v}
                role="radio"
                aria-checked={filters.visibility === v}
                onClick={() => onChange({ visibility: v })}
                className={cn("flex-1 rounded px-2 py-1 text-[12px] capitalize", filters.visibility === v ? "bg-accent font-medium" : "text-muted-foreground")}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-2 text-[13px]">
          <Checkbox checked={filters.starredOnly} onCheckedChange={(v) => onChange({ starredOnly: !!v })} />
          Starred only
        </label>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <div className="text-[12px] font-semibold text-muted-foreground">Updated</div>
            <Select value={filters.updated} onValueChange={(v) => onChange({ updated: v as DateRange })} options={RANGES} className="h-7 text-[12px]" />
          </div>
          <div className="space-y-1">
            <div className="text-[12px] font-semibold text-muted-foreground">Created</div>
            <Select value={filters.created} onValueChange={(v) => onChange({ created: v as DateRange })} options={RANGES} className="h-7 text-[12px]" />
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-[12px] font-semibold text-muted-foreground">Number of files</div>
          <Select
            value={String(filters.minFiles ?? 0)}
            onValueChange={(v) => onChange({ minFiles: Number(v) || null })}
            options={[
              { value: "0", label: "Any" },
              { value: "2", label: "2 or more (multi-file)" },
              { value: "3", label: "3 or more" },
              { value: "5", label: "5 or more" },
            ]}
            className="h-7 text-[12px]"
          />
        </div>
        {collections.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[12px] font-semibold text-muted-foreground">Collections (any of)</div>
            <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
              {collections.map((c) => (
                <button
                  key={c.id}
                  onClick={() => onChange({ collections: toggle(filters.collections ?? [], c.id) })}
                  className={cn(
                    "rounded-md border px-1.5 py-0.5 text-[12px]",
                    filters.collections?.includes(c.id) ? "border-primary/40 bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {langs.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[12px] font-semibold text-muted-foreground">Language</div>
            <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
              {langs.map(([l, c]) => (
                <button
                  key={l}
                  onClick={() => onChange({ languages: toggle(filters.languages, l) })}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[12px]",
                    filters.languages.includes(l) ? "border-primary/40 bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <LanguageDot language={l} className="size-2" />
                  {l} <span className="opacity-60">{c}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {tags.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[12px] font-semibold text-muted-foreground">Tags (all of)</div>
            <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
              {tags.map(([t, c]) => (
                <button
                  key={t}
                  onClick={() => onChange({ tags: toggle(filters.tags, t) })}
                  className={cn(
                    "rounded-md border px-1.5 py-0.5 text-[12px]",
                    filters.tags.includes(t) ? "border-primary/40 bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  #{t} <span className="opacity-60">{c}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Removable chips for the active filters. */
export function FilterChips({ filters, onChange, collections }: { filters: Filters; onChange: (p: Partial<Filters>) => void; collections: Collection[] }) {
  const chips: { label: string; clear: () => void }[] = [];
  if (filters.visibility !== "all") chips.push({ label: filters.visibility === "public" ? "Public" : "Secret", clear: () => onChange({ visibility: "all" }) });
  if (filters.starredOnly) chips.push({ label: "Starred", clear: () => onChange({ starredOnly: false }) });
  for (const l of filters.languages) chips.push({ label: l, clear: () => onChange({ languages: filters.languages.filter((x) => x !== l) }) });
  for (const t of filters.tags) chips.push({ label: `#${t}`, clear: () => onChange({ tags: filters.tags.filter((x) => x !== t) }) });
  for (const id of filters.collections ?? []) {
    const c = collections.find((x) => x.id === id);
    if (c) chips.push({ label: c.name, clear: () => onChange({ collections: filters.collections.filter((x) => x !== id) }) });
  }
  if (filters.minFiles) chips.push({ label: `${filters.minFiles}+ files`, clear: () => onChange({ minFiles: null }) });
  if (filters.updated !== "any") chips.push({ label: `Updated: ${RANGES.find((r) => r.value === filters.updated)?.label}`, clear: () => onChange({ updated: "any" }) });
  if (filters.created !== "any") chips.push({ label: `Created: ${RANGES.find((r) => r.value === filters.created)?.label}`, clear: () => onChange({ created: "any" }) });
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {chips.map((c) => (
        <span key={c.label} className="inline-flex items-center gap-0.5 rounded-md bg-primary/10 py-px pr-0.5 pl-1.5 text-[12px] text-primary">
          {c.label}
          <button aria-label={`Remove filter ${c.label}`} onClick={c.clear} className="rounded p-0.5 hover:bg-primary/15">
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
    </div>
  );
}
