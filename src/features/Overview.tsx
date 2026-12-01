import * as React from "react";
import { ClockIcon, CopyIcon, BookmarkIcon, PlusIcon, SearchIcon } from "lucide-react";
import { displayTitle, languageStats, primaryLanguage } from "@/lib/gist";
import type { GistSummary } from "@/lib/types";
import { relativeTime, shortTime } from "@/lib/utils";
import { useAuth, useGists, useSync } from "@/hooks/queries";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { useExplorer, type Scope } from "@/stores/explorer";
import { revealExplorer } from "@/hooks/useShortcuts";
import { openModeFor } from "@/components/shell/Explorer";
import type { Filters } from "@/lib/gist";
import { useSettings } from "@/stores/settings";
import { LangBadge, LanguageDot } from "@/components/common";
import { CompactCopyButton } from "@/components/CopyButton";
import { GistContextMenu } from "@/components/GistCard";
import { Button } from "@/components/ui/button";
import { Kbd, Skeleton, Tooltip } from "@/components/ui/misc";

/** Shows a section of the Library (optionally filtered). */
function showInExplorer(scope: Scope, filters?: Partial<Filters>) {
  const ex = useExplorer.getState();
  ex.setScope(scope);
  if (filters) ex.setFilters({ ...filters }, scope);
  revealExplorer();
}

function Stat({ label, value, onClick }: { label: string; value: number; onClick?: () => void }) {
  return (
    <button onClick={onClick} className="group flex flex-col items-start rounded-md px-3 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
      <span className="text-[22px] leading-7 font-semibold tracking-tight tabular-nums">{value.toLocaleString()}</span>
      <span className="text-[12.5px] text-muted-foreground group-hover:text-foreground">{label}</span>
    </button>
  );
}

/** A titled section: no box, just a heading and a hairline (Refined Concept A). */
function Panel({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex min-h-0 flex-col">
      <header className="flex h-9 items-center justify-between border-b">
        <h2 className="text-[14px] font-semibold">{title}</h2>
        {action}
      </header>
      <div className="min-h-0 flex-1 py-1">{children}</div>
    </section>
  );
}

function MiniRow({ gist, meta }: { gist: GistSummary; meta: string }) {
  return (
    <GistContextMenu gist={gist}>
      <div
        onClick={(e) => useWorkspace.getState().openGist(gist.id, openModeFor(e))}
        onAuxClick={(e) => e.button === 1 && useWorkspace.getState().openGist(gist.id, "background")}
        className="group relative -mx-2 flex h-8 items-center gap-[9px] rounded-[5px] px-2 hover:bg-accent"
        role="button"
        title={gist.files.map((f) => f.filename).join(", ")}
      >
        <LangBadge language={primaryLanguage(gist)} />
        <span className="min-w-0 flex-1 truncate text-[13.5px]">{displayTitle(gist, useSettings.getState().settings.showExtensions)}</span>
        <span className="shrink-0 text-[12px] text-muted-foreground group-hover:invisible">{meta}</span>
        <CompactCopyButton gist={gist} className="absolute right-1 opacity-0 group-hover:opacity-100" />
      </div>
    </GistContextMenu>
  );
}

function MiniList({ gists, meta, empty }: { gists: GistSummary[]; meta: (g: GistSummary) => string; empty: string }) {
  if (!gists.length) return <p className="py-5 text-[13px] text-muted-foreground">{empty}</p>;
  return (
    <div>
      {gists.map((g) => (
        <MiniRow key={g.id} gist={g} meta={meta(g)} />
      ))}
    </div>
  );
}

/** Ranked bar list: bar length = count (one accent hue); the dot carries language identity. */
function LanguageBars({ gists }: { gists: GistSummary[] }) {
  const stats = languageStats(gists);
  const top = stats.slice(0, 8);
  const rest = stats.slice(8).reduce((a, s) => a + s.count, 0);
  const rows = rest ? [...top, { language: "Other", count: rest }] : top;
  const max = Math.max(1, ...rows.map((r) => r.count));
  const total = gists.length || 1;
  const go = (lang: string) => {
    if (lang === "Other") return;
    showInExplorer("mine", { languages: [lang] });
  };
  if (!rows.length) return <p className="py-5 text-[13px] text-muted-foreground">No gists yet.</p>;
  return (
    <ul className="space-y-0.5 py-1" aria-label="Gists by primary language">
      {rows.map((r) => (
        <li key={r.language}>
          <Tooltip content={`${r.language}: ${r.count.toLocaleString()} gists (${Math.round((r.count / total) * 100)}%)`} side="left">
            <button onClick={() => go(r.language)} className="group -mx-2 grid w-[calc(100%+1rem)] grid-cols-[7.5rem_1fr_2.5rem] items-center gap-3 rounded-[5px] px-2 py-1 text-left hover:bg-accent">
              <span className="flex min-w-0 items-center gap-1.5 text-[12.5px]">
                {r.language === "Other" ? <span className="size-2.5 shrink-0 rounded-full bg-muted-foreground/40" /> : <LanguageDot language={r.language} />}
                <span className="truncate">{r.language}</span>
              </span>
              <span className="h-2 rounded-r-[4px] bg-primary/75 transition-colors group-hover:bg-primary" style={{ width: `${Math.max(2, (r.count / max) * 100)}%` }} />
              <span className="text-right text-[12px] tabular-nums text-muted-foreground">{r.count.toLocaleString()}</span>
            </button>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}

export function Overview() {
  const { data: gists, isLoading } = useGists();
  const { data: auth } = useAuth();
  const { data: sync } = useSync();
  const shortcuts = useSettings((s) => s.settings.shortcuts);
  const go = (s: Scope) => showInExplorer(s);
  const all = gists ?? [];

  const d = React.useMemo(() => {
    const mine = all.filter((g) => g.isMine);
    const byDate = (k: "lastViewedAt" | "lastCopiedAt") => (a: GistSummary, b: GistSummary) => Date.parse(b[k] ?? "") - Date.parse(a[k] ?? "");
    return {
      mine,
      pub: mine.filter((g) => g.public).length,
      secret: mine.filter((g) => !g.public).length,
      starred: all.filter((g) => g.isStarred).length,
      files: mine.reduce((a, g) => a + g.files.length, 0),
      updated: [...mine].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 6),
      viewed: all.filter((g) => g.lastViewedAt || g.lastCopiedAt).sort((a, b) =>
        Math.max(Date.parse(b.lastViewedAt ?? "") || 0, Date.parse(b.lastCopiedAt ?? "") || 0) -
        Math.max(Date.parse(a.lastViewedAt ?? "") || 0, Date.parse(a.lastCopiedAt ?? "") || 0)).slice(0, 6),
      copied: all.filter((g) => g.copyCount > 0).sort((a, b) => b.copyCount - a.copyCount || byDate("lastCopiedAt")(a, b)).slice(0, 6),
      favorites: all.filter((g) => g.favorite).sort((a, b) => Date.parse(b.pinnedAt ?? "") - Date.parse(a.pinnedAt ?? "")).slice(0, 6),
    };
  }, [all]);

  const loading = isLoading || (!all.length && sync?.status.state === "syncing");
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-7 px-8 py-7">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-semibold tracking-tight">
              {greet}
              {auth?.account ? `, ${auth.account.name?.split(" ")[0] || auth.account.login}` : ""}
            </h1>
            <p className="text-[13px] text-muted-foreground">Your library at a glance. Everything here is also in the Library tab.</p>
          </div>
          <Button variant="outline" onClick={() => useUi.getState().setPaletteOpen(true)} className="text-muted-foreground">
            <SearchIcon /> Find a snippet
            <Kbd keys={shortcuts.palette ?? "Ctrl+K"} className="ml-2 h-4 border-0 bg-transparent px-0.5 shadow-[inset_0_0_0_1px_var(--border)]" />
          </Button>
          <Button onClick={() => useWorkspace.getState().openNew()}>
            <PlusIcon /> New gist
          </Button>
        </div>

        {loading ? (
          <Skeleton className="h-12 w-2/3" />
        ) : (
          <div className="-mx-3 flex flex-wrap gap-x-4 gap-y-1" aria-label="Library summary">
            <Stat label="Gists" value={d.mine.length} onClick={() => go("mine")} />
            <Stat label="Public" value={d.pub} onClick={() => showInExplorer("mine", { visibility: "public" })} />
            <Stat label="Secret" value={d.secret} onClick={() => showInExplorer("mine", { visibility: "secret" })} />
            <Stat label="Starred" value={d.starred} onClick={() => go("starred")} />
            <Stat label="Files" value={d.files} onClick={() => go("mine")} />
          </div>
        )}

        <div className="grid gap-x-10 gap-y-7 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <Panel title="Recently updated" action={<Button variant="link" size="sm" onClick={() => go("mine")}>View all</Button>}>
              <MiniList gists={d.updated} meta={(g) => relativeTime(g.updatedAt)} empty="No gists yet — create your first one." />
            </Panel>
          </div>
          <Panel title="Languages">
            <LanguageBars gists={d.mine} />
          </Panel>
        </div>

        <div className="grid gap-x-10 gap-y-7 md:grid-cols-3">
          <Panel title="Favorites" action={<BookmarkIcon className="size-3.5 text-muted-foreground" />}>
            <MiniList gists={d.favorites} meta={(g) => shortTime(g.pinnedAt)} empty="Bookmark snippets you reuse (Ctrl+D)." />
          </Panel>
          <Panel title="Frequently copied" action={<CopyIcon className="size-3.5 text-muted-foreground" />}>
            <MiniList gists={d.copied} meta={(g) => g.copyCount + "×"} empty="Copy a snippet to see it here." />
          </Panel>
          <Panel title="Recently accessed" action={<ClockIcon className="size-3.5 text-muted-foreground" />}>
            <MiniList
              gists={d.viewed}
              meta={(g) => shortTime([g.lastViewedAt, g.lastCopiedAt].filter(Boolean).sort().pop() ?? null)}
              empty="Snippets you open appear here."
            />
          </Panel>
        </div>
      </div>
    </div>
  );
}
