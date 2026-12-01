import * as React from "react";
import { listen, emitTo } from "@tauri-apps/api/event";
import { CheckIcon, BookmarkIcon, SearchIcon, StarIcon } from "lucide-react";
import { api } from "@/lib/ipc";
import { fileLanguage, gistTitle, primaryLanguage } from "@/lib/gist";
import { cn, relativeTime } from "@/lib/utils";
import { invalidateLocal, reportError, useGistDetail } from "@/hooks/queries";
import { useGistSearch } from "@/components/CommandPalette";
import { CodePreview, LanguageDot } from "@/components/common";
import { Kbd } from "@/components/ui/misc";
import type { CopyMode, GistSummary } from "@/lib/types";

function Preview({ gist }: { gist: GistSummary }) {
  const { data, isLoading } = useGistDetail(gist);
  const f = data?.files[0];
  const code = f?.content?.split("\n").slice(0, 60).join("\n") ?? gist.preview ?? "";
  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="border-b px-3 py-2">
        <div className="truncate text-[13px] font-semibold">{gistTitle(gist)}</div>
        <div className="truncate font-mono text-[12px] text-muted-foreground">{gist.files.map((x) => x.filename).join(", ")}</div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden bg-code p-3">
        {code ? (
          <CodePreview code={code} filename={gist.files[0]?.filename ?? ""} language={gist.files[0] ? fileLanguage(gist.files[0]) : null} />
        ) : (
          <p className="text-[12px] text-muted-foreground">{isLoading ? "Loading…" : "No preview available"}</p>
        )}
      </div>
    </div>
  );
}

/** Lightweight launcher shown by the global hotkey: search → copy → back to your app. */
export function QuickWindow() {
  const [query, setQuery] = React.useState("");
  const [index, setIndex] = React.useState(0);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const { results } = useGistSearch(query, 30);
  const current = results[Math.min(index, results.length - 1)];

  React.useEffect(() => {
    document.documentElement.classList.add("quick-window");
    api.getSettings().then((s) => {
      const dark = s.theme === "dark" || (s.theme !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.classList.toggle("dark", dark);
      if (s.accent) document.documentElement.dataset.accent = s.accent;
    });
    const un = listen("quick://shown", () => {
      setQuery("");
      setIndex(0);
      setCopiedId(null);
      invalidateLocal();
      requestAnimationFrame(() => inputRef.current?.focus());
    });
    inputRef.current?.focus();
    return () => {
      un.then((f) => f());
    };
  }, []);

  React.useEffect(() => setIndex(0), [query]);
  React.useEffect(() => {
    listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const doCopy = async (g: GistSummary, mode: CopyMode) => {
    try {
      await api.copyGist(g.id, mode);
      setCopiedId(g.id);
      setTimeout(() => api.hideQuickWindow(), 350);
    } catch (e) {
      reportError(e, "Copy failed");
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.max(0, Math.min(results.length - 1, i + 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (query) setQuery("");
      else api.hideQuickWindow();
    } else if (e.key === "Enter" && current) {
      e.preventDefault();
      if (e.ctrlKey) {
        emitTo("main", "app://command", `open:${current.id}`).catch(() => {});
        api.showMainWindow();
        api.hideQuickWindow();
      } else {
        void doCopy(current, e.shiftKey ? (current.files.length > 1 ? "markdown_all" : "markdown") : "auto");
      }
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden border bg-popover text-popover-foreground" onKeyDown={onKeyDown}>
      <div className="flex items-center gap-2 border-b px-3">
        <SearchIcon className="size-4 text-muted-foreground" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search your gists…"
          spellCheck={false}
          className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
        />
        <span className="text-[12px] text-muted-foreground">GistDock</span>
      </div>
      <div className="flex min-h-0 flex-1">
        <div ref={listRef} className="w-[55%] shrink-0 overflow-y-auto border-r p-1.5">
          {results.length === 0 && <p className="py-10 text-center text-[13px] text-muted-foreground">No matching gists</p>}
          {results.map((g, i) => (
            <div
              key={g.id}
              data-index={i}
              onMouseMove={() => setIndex(i)}
              onClick={() => doCopy(g, "auto")}
              className={cn("flex items-center gap-2 rounded-md px-2.5 py-1.5", i === index && "bg-accent")}
            >
              <LanguageDot language={primaryLanguage(g)} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="truncate text-[13px] font-medium">{gistTitle(g)}</span>
                  {g.favorite && <BookmarkIcon className="size-3 shrink-0 text-primary" />}
                  {g.isStarred && <StarIcon className="size-3 shrink-0 fill-amber-400 text-amber-400" />}
                </div>
                <div className="truncate text-[12px] text-muted-foreground">
                  {g.files.length} file{g.files.length === 1 ? "" : "s"} · {relativeTime(g.updatedAt)}
                </div>
              </div>
              {copiedId === g.id && <CheckIcon className="size-4 text-emerald-500" />}
            </div>
          ))}
        </div>
        <div className="min-w-0 flex-1">{current && <Preview gist={current} />}</div>
      </div>
      <div className="flex items-center gap-4 border-t px-3 py-1.5 text-[12px] text-muted-foreground">
        <span className="flex items-center gap-1">
          <Kbd keys="Enter" /> copy
        </span>
        <span className="flex items-center gap-1">
          <Kbd keys="Shift+Enter" /> Markdown
        </span>
        <span className="flex items-center gap-1">
          <Kbd keys="Ctrl+Enter" /> open in GistDock
        </span>
        <span className="ml-auto flex items-center gap-1">
          <Kbd keys="Escape" /> close
        </span>
      </div>
    </div>
  );
}
