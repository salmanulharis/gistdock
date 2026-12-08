import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  BookOpenIcon,
  CodeIcon,
  LibraryBigIcon,
  DatabaseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  InfoIcon,
  KeyboardIcon,
  LogOutIcon,
  MessageSquareIcon,
  MonitorIcon,
  MoonIcon,
  MousePointerClickIcon,
  PaletteIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
  SunIcon,
  Trash2Icon,
  UploadIcon,
  UserIcon,
  CopyIcon,
} from "lucide-react";
import { api, toAppError } from "@/lib/ipc";
import type { Accent, Settings } from "@/lib/types";
import { cn, formatBytes, formatDate, relativeTime } from "@/lib/utils";
import { DEFAULT_SHORTCUTS, FIXED_SHORTCUTS, LIST_KEYS, SHORTCUT_LABELS, eventToShortcut, findConflicts, normalizeShortcut, type ShortcutAction } from "@/lib/shortcuts";
import { signOutFlow } from "@/components/shell/Chrome";
import { useDrafts } from "@/stores/drafts";
import { invalidateLocal, qk, reportError, useAppInfo, useAuth, useSync, useSyncNow } from "@/hooks/queries";
import { useSettings } from "@/stores/settings";
import { confirmAction, useUi } from "@/stores/ui";
import { Avatar } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd, Select, Switch } from "@/components/ui/misc";

const SECTIONS = [
  { key: "appearance", label: "Appearance", icon: PaletteIcon },
  { key: "library", label: "Library", icon: LibraryBigIcon },
  { key: "reading", label: "Reading", icon: BookOpenIcon },
  { key: "comments", label: "Comments", icon: MessageSquareIcon },
  { key: "code", label: "Code", icon: CodeIcon },
  { key: "behavior", label: "Behavior", icon: SlidersHorizontalIcon },
  { key: "copy", label: "Copy", icon: CopyIcon },
  { key: "keyboard", label: "Keyboard", icon: KeyboardIcon },
  { key: "storage", label: "Storage", icon: DatabaseIcon },
  { key: "account", label: "Account", icon: UserIcon },
  { key: "about", label: "About", icon: InfoIcon },
] as const;

const ACCENTS: { key: Accent; color: string; label?: string }[] = [
  { key: "blue", color: "#005fb8", label: "Windows Blue (default)" },
  { key: "indigo", color: "oklch(0.51 0.23 277)" },
  { key: "violet", color: "oklch(0.54 0.25 293)" },
  { key: "green", color: "oklch(0.56 0.15 152)" },
  { key: "teal", color: "oklch(0.56 0.11 190)" },
  { key: "orange", color: "oklch(0.62 0.19 45)" },
  { key: "rose", color: "oklch(0.58 0.22 12)" },
  { key: "slate", color: "oklch(0.37 0.03 260)" },
];

const CODE_FONTS = ["Cascadia Code", "Cascadia Mono", "Consolas", "JetBrains Mono", "Fira Code", "Source Code Pro", "Courier New"];

function Row({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  const id = React.useId();
  // Name a switch or select after the row title so screen readers don't announce an
  // anonymous "switch, off". (Buttons keep their own visible text as name.)
  const control =
    React.isValidElement<Record<string, unknown>>(children) &&
    (children.type === Switch || children.type === Select) &&
    children.props["aria-label"] == null &&
    children.props["aria-labelledby"] == null
      ? React.cloneElement(children, { "aria-labelledby": `${id}-t`, "aria-describedby": description ? `${id}-d` : undefined })
      : children;
  return (
    <div className="flex items-center justify-between gap-6 border-b py-3.5 last:border-0">
      <div className="min-w-0">
        <div id={`${id}-t`} className="text-[13.5px] font-medium">
          {title}
        </div>
        {description && (
          <div id={`${id}-d`} className="mt-0.5 text-[12px] text-muted-foreground">
            {description}
          </div>
        )}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

function Card({ title, children, id }: { title: string; children: React.ReactNode; id: string }) {
  return (
    <section id={`settings-${id}`} className="scroll-mt-4">
      <h2 className="mb-2 text-[15px] font-semibold">{title}</h2>
      <div className="rounded-lg border bg-card px-4">{children}</div>
    </section>
  );
}

function useSave() {
  const update = useSettings((s) => s.update);
  return (patch: Partial<Settings>) =>
    update(patch).catch((e) => {
      const err = toAppError(e);
      toast.error("Setting not saved", { description: err.message });
    });
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[] }) {
  return (
    <div className="flex rounded-md border p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn("flex items-center gap-1.5 rounded px-2.5 py-1 text-[12px]", value === o.value ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ShortcutRecorder({ value, onChange, global }: { value: string; onChange: (v: string) => void; global?: boolean }) {
  const [recording, setRecording] = React.useState(false);
  return (
    <button
      onClick={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (!recording) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") return setRecording(false);
        const sc = eventToShortcut(e.nativeEvent);
        if (!sc) return;
        const hasMod = /^(Ctrl|Alt|Meta)\+/.test(sc) || (global === false && /^F\d+$/.test(sc));
        if (!hasMod) return toast.error("Use at least one modifier key (Ctrl or Alt).");
        if (global && !/(Ctrl|Alt)/.test(sc)) return toast.error("Global shortcuts need Ctrl or Alt.");
        onChange(sc);
        setRecording(false);
      }}
      className={cn(
        "flex h-8 min-w-36 items-center justify-center rounded-md border px-2 text-[12px] outline-none",
        recording ? "border-primary bg-primary/5 text-primary ring-2 ring-primary/20" : "hover:bg-accent",
      )}
    >
      {recording ? "Press keys… (Esc to cancel)" : <Kbd keys={value} />}
    </button>
  );
}

/** Comment titles: built-in rules, or a model already installed in Ollama on this PC. */
function CommentTitlesCard({ s, save }: { s: Settings; save: (p: Partial<Settings>) => void }) {
  const useOllama = s.commentTitleProvider === "ollama";
  const status = useQuery({ queryKey: ["ollamaStatus"], queryFn: api.ollamaStatus, enabled: s.commentTitles, staleTime: 30_000 });
  const models = status.data?.models ?? [];
  const value = useOllama && s.ollamaModel ? `ollama:${s.ollamaModel}` : "builtin";
  const options = [
    { value: "builtin", label: "Built-in (instant)" },
    ...models.map((m) => ({ value: `ollama:${m.name}`, label: `${m.name}${m.parameterSize ? ` · ${m.parameterSize}` : ""}` })),
  ];
  if (value !== "builtin" && !models.some((m) => `ollama:${m.name}` === value)) options.push({ value, label: `${s.ollamaModel} (not available)` });

  let note: string;
  if (!useOllama) {
    note = "Instant rules for prompts, headings, steps, links and code. Nothing is sent anywhere.";
  } else if (status.isLoading) {
    note = "Checking Ollama on this PC…";
  } else if (!status.data?.running) {
    note = "Ollama isn't running on this PC, so built-in titles are used until it is.";
  } else if (!models.some((m) => m.name === s.ollamaModel)) {
    note = "This model isn't installed in Ollama on this PC any more, so built-in titles are used.";
  } else {
    note = `Runs in Ollama ${status.data.version ?? ""} on this PC; comment text never leaves it. Only the open gist's comments are titled, one at a time.`;
  }

  return (
    <Card title="Comments" id="comments">
      <Row title="Comment titles" description="A short title above each comment. Titles are kept on this PC only; comments on GitHub are never changed.">
        <Switch checked={s.commentTitles} onCheckedChange={(commentTitles) => save({ commentTitles })} />
      </Row>
      {s.commentTitles && (
        <Row
          title="Generate titles with"
          description={
            <>
              {note}
              {status.data?.running && models.length === 0 && " No local text models are installed in Ollama; GistDock never downloads models."}
            </>
          }
        >
          <Select
            value={value}
            onValueChange={(v) =>
              save(v === "builtin" ? { commentTitleProvider: "builtin" } : { commentTitleProvider: "ollama", ollamaModel: v.slice("ollama:".length) })
            }
            options={options}
            className="w-56"
          />
        </Row>
      )}
    </Card>
  );
}

export function SettingsPage() {
  const s = useSettings((st) => st.settings);
  const save = useSave();
  const { data: auth } = useAuth();
  const { data: info } = useAppInfo();
  const { data: sync } = useSync();
  const syncNow = useSyncNow();
  const stats = useQuery({ queryKey: qk.cacheStats, queryFn: api.cacheStats });
  const [active, setActive] = React.useState<string>("appearance");
  const [clientId, setClientId] = React.useState(s.githubClientId ?? "");
  React.useEffect(() => setClientId(s.githubClientId ?? ""), [s.githubClientId]);
  const conflicts = findConflicts(s.shortcuts);

  const scrollTo = (k: string) => {
    setActive(k);
    document.getElementById(`settings-${k}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const signOut = () => void signOutFlow();
  const draftCounts = useQuery({ queryKey: ["draftCounts"], queryFn: api.draftCounts, staleTime: 5_000 });
  const deleteDrafts = async () => {
    const n = draftCounts.data?.mine ?? 0;
    const ok = await confirmAction({
      title: `Delete ${n} unsaved draft${n === 1 ? "" : "s"}?`,
      description: "These edits exist only on this PC and have not been saved to GitHub. They will be permanently deleted. Tabs showing them will return to the saved version.",
      confirmLabel: "Delete drafts",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deleteAllDrafts();
      await useDrafts.getState().hydrate();
      useDrafts.getState().clearRecovered();
      draftCounts.refetch();
      toast.success("Drafts deleted");
    } catch (e) {
      reportError(e);
    }
  };

  const clearCache = async () => {
    const ok = await confirmAction({
      title: "Clear cached gist data?",
      description: "Cached gists and file contents are removed and will be downloaded again on the next sync. Collections, tags, favorites and settings are kept.",
      confirmLabel: "Clear cache",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.clearCache();
      invalidateLocal();
      stats.refetch();
      toast.success("Cache cleared");
    } catch (e) {
      reportError(e);
    }
  };

  const clearActivity = async () => {
    const ok = await confirmAction({
      title: "Clear activity history?",
      description: "Removes the local activity log and usage statistics.",
      confirmLabel: "Clear",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.clearActivity();
      invalidateLocal();
      toast.success("Activity cleared");
    } catch (e) {
      reportError(e);
    }
  };

  const exportMeta = async () => {
    try {
      const p = await api.exportMetadata();
      if (p) toast.success("Backup saved", { description: p });
    } catch (e) {
      reportError(e, "Export failed");
    }
  };

  const importMeta = async () => {
    const ok = await confirmAction({
      title: "Restore from a backup?",
      description: "Your current collections, tags and favorites will be replaced by the backup's contents. Settings in the backup are applied too.",
      confirmLabel: "Choose backup file…",
    });
    if (!ok) return;
    try {
      const done = await api.importMetadata(true);
      if (done) {
        await useSettings.getState().load();
        invalidateLocal();
        toast.success("Backup restored");
      }
    } catch (e) {
      reportError(e, "Restore failed");
    }
  };

  return (
    <div className="flex h-full min-h-0">
      <aside className="w-48 shrink-0 space-y-0.5 border-r p-3">
        <h1 className="px-2 pb-2 text-[15px] font-semibold">Settings</h1>
        {SECTIONS.map((x) => (
          <button
            key={x.key}
            onClick={() => scrollTo(x.key)}
            className={cn(
              "flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground",
              active === x.key && "bg-accent font-medium text-foreground",
            )}
          >
            <x.icon className="size-4" /> {x.label}
          </button>
        ))}
      </aside>

      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-8 p-6">
          <Card title="Appearance" id="appearance">
            <Row title="Theme" description="Follow Windows, or always use light or dark.">
              <Segmented
                value={s.theme}
                onChange={(theme) => save({ theme })}
                options={[
                  { value: "system", label: <><MonitorIcon className="size-3.5" /> System</> },
                  { value: "light", label: <><SunIcon className="size-3.5" /> Light</> },
                  { value: "dark", label: <><MoonIcon className="size-3.5" /> Dark</> },
                ]}
              />
            </Row>
            <Row title="Accent color">
              <div className="flex gap-1.5">
                {ACCENTS.map((a) => (
                  <button
                    key={a.key}
                    aria-label={a.label ?? a.key}
                    aria-pressed={s.accent === a.key}
                    title={a.label ?? a.key}
                    onClick={() => save({ accent: a.key })}
                    className={cn("size-6 rounded-full ring-offset-2 ring-offset-card transition", s.accent === a.key && "ring-2 ring-foreground/60")}
                    style={{ background: a.color }}
                  />
                ))}
              </div>
            </Row>
            <Row title="Interface text size">
              <Select
                value={String(s.uiFontSize)}
                onValueChange={(v) => save({ uiFontSize: Number(v) })}
                options={[13, 14, 15, 16].map((n) => ({ value: String(n), label: `${n}px${n === 14 ? " (default)" : ""}` }))}
                className="w-40"
              />
            </Row>
          </Card>

          <Card title="Library" id="library">
            <Row title="Layout" description="A roomy list, or cards. Also in the Library's View menu.">
              <Segmented
                value={s.libraryLayout}
                onChange={(libraryLayout) => save({ libraryLayout })}
                options={[
                  { value: "list", label: "List" },
                  { value: "cards", label: "Cards" },
                ]}
              />
            </Row>
            <Row title="Rows" description="Comfortable rows show up to two lines (in the Library, the title and an excerpt); Compact rows show one line, in the Library and the gist sidebar.">
              <Segmented
                value={s.density}
                onChange={(density) => save({ density })}
                options={[
                  { value: "comfortable", label: "Comfortable" },
                  { value: "compact", label: "Compact" },
                ]}
              />
            </Row>
            <Row title="Show excerpts" description="The first line of real text under each title. Read from this PC's cache; nothing is sent anywhere.">
              <Switch checked={s.libraryExcerpts} onCheckedChange={(libraryExcerpts) => save({ libraryExcerpts })} />
            </Row>
            <Row title="Show file extensions" description="Titles hide .txt and .md by default. The full filename is always in the tooltip and the reader.">
              <Switch checked={s.showExtensions} onCheckedChange={(showExtensions) => save({ showExtensions })} />
            </Row>
            <Row title="Type and collection columns">
              <Switch checked={s.libraryColumns} onCheckedChange={(libraryColumns) => save({ libraryColumns })} />
            </Row>
            <Row
              title="Show gist sidebar beside the reader"
              description="Drag its edge to resize (double-click resets it to 320 px); Ctrl+B hides and shows it. In windows too narrow for it, or with this off, Ctrl+B opens it over the reader and Esc returns to reading."
            >
              <Switch checked={s.libraryDocked} onCheckedChange={(libraryDocked) => save({ libraryDocked, ...(libraryDocked ? { explorerCollapsed: false } : {}) })} />
            </Row>
            <Row title="Search preview" description={`Shows the matching text beside search results on windows ${1280} px and wider. Drag its edge to resize.`}>
              <Switch checked={s.searchPreview} onCheckedChange={(searchPreview) => save({ searchPreview })} />
            </Row>
          </Card>

          <Card title="Reading" id="reading">
            <Row
              title="Open Markdown files in"
              description="Raw shows the file exactly as stored: Markdown syntax, spacing and line breaks, with no formatting, highlighting or line numbers. Plain text always opens in Raw and programming files in Code. Copy always uses the original file."
            >
              <Segmented
                value={s.markdownView}
                onChange={(markdownView) => save({ markdownView })}
                options={[
                  { value: "raw", label: "Raw" },
                  { value: "preview", label: "Preview" },
                ]}
              />
            </Row>
            <Row title="Raw text font" description="Proportional reads more easily; Monospace keeps ASCII tables and aligned columns lined up. Also on the toolbar in Raw view.">
              <Segmented
                value={s.readingMono ? "mono" : "sans"}
                onChange={(v) => save({ readingMono: v === "mono" })}
                options={[
                  { value: "sans", label: "Proportional" },
                  { value: "mono", label: "Monospace" },
                ]}
              />
            </Row>
            <Row title="Wrap long lines in Raw view" description="Off: long lines scroll sideways. Code view has its own Word wrap. Both are also on the toolbar.">
              <Switch checked={s.rawWrap} onCheckedChange={(rawWrap) => save({ rawWrap })} />
            </Row>
            <Row title="Preview width" description="Width of rendered Markdown, left-aligned under the title: Narrow 600 px, Comfortable 680 px, Wide 860 px; Full width uses the whole reader. Raw and Code always use the full width.">
              <Segmented
                value={s.readingWidth}
                onChange={(readingWidth) => save({ readingWidth })}
                options={[
                  { value: "narrow", label: "Narrow" },
                  { value: "comfortable", label: "Comfortable" },
                  { value: "wide", label: "Wide" },
                  { value: "full", label: "Full width" },
                ]}
              />
            </Row>
            <Row title="Preview font" description="For rendered Markdown.">
              <Segmented
                value={s.readingFont}
                onChange={(readingFont) => save({ readingFont })}
                options={[
                  { value: "sans", label: "Segoe UI" },
                  { value: "serif", label: <span style={{ fontFamily: "var(--font-serif)" }}>Serif</span> },
                ]}
              />
            </Row>
            <Row title="Text size" description="Raw text is 2 px and Preview 3 px larger than code.">
              <Select
                value={String(s.codeFontSize)}
                onValueChange={(v) => save({ codeFontSize: Number(v) })}
                options={[11, 12, 13, 14, 15, 16, 18, 20].map((n) => ({ value: String(n), label: `${n + 2}px Raw · ${n}px code${n === 13 ? " (default)" : ""}` }))}
                className="w-56"
              />
            </Row>
          </Card>

          <CommentTitlesCard s={s} save={save} />

          <Card title="Code" id="code">
            <Row title="Code font" description="Fonts must be installed on this PC.">
              <Select value={s.codeFont} onValueChange={(codeFont) => save({ codeFont })} options={CODE_FONTS.map((f) => ({ value: f, label: <span style={{ fontFamily: f }}>{f}</span> }))} className="w-48" />
            </Row>

            <Row title="Editor theme" description="Use a different theme for code than the rest of the app.">
              <Segmented
                value={s.editorTheme}
                onChange={(editorTheme) => save({ editorTheme })}
                options={[
                  { value: "auto", label: "Match app" },
                  { value: "light", label: "Light" },
                  { value: "dark", label: "Dark" },
                ]}
              />
            </Row>
          </Card>

          <Card title="Behavior" id="behavior">
            <Row title="Launch on Windows startup" description="Starts minimized in the system tray.">
              <Switch checked={s.launchOnStartup} onCheckedChange={(launchOnStartup) => save({ launchOnStartup })} />
            </Row>
            <Row title="Open gists in a preview tab" description="A single-click opens a reusable tab (italic title) that the next gist replaces. Double-click or edit to keep it. Tabs with unsaved work are never replaced.">
              <Switch checked={s.previewTabs} onCheckedChange={(previewTabs) => save({ previewTabs })} />
            </Row>
            <Row title="On startup">
              <Select
                value={s.startup}
                onValueChange={(v) => save({ startup: v as Settings["startup"] })}
                options={[
                  { value: "restore", label: "Restore open tabs" },
                  { value: "home", label: "Open the Library (keep pinned tabs and drafts)" },
                ]}
                className="w-72"
              />
            </Row>
            <Row title="Show the details panel by default" description="Info, comments and history next to the code.">
              <Switch checked={s.detailsOpenByDefault} onCheckedChange={(detailsOpenByDefault) => save({ detailsOpenByDefault })} />
            </Row>
            <Row title="Close to system tray" description="Closing the window keeps GistDock running in the tray.">
              <Switch checked={s.closeToTray} onCheckedChange={(closeToTray) => save({ closeToTray })} />
            </Row>
            <Row title="Minimize to system tray">
              <Switch checked={s.minimizeToTray} onCheckedChange={(minimizeToTray) => save({ minimizeToTray })} />
            </Row>
            <Row title="Background synchronization" description="Periodically fetch changes from GitHub (incremental and lightweight).">
              <Switch checked={s.backgroundSync} onCheckedChange={(backgroundSync) => save({ backgroundSync })} />
            </Row>
            <Row title="Refresh interval">
              <Select
                value={String(s.syncIntervalMinutes)}
                disabled={!s.backgroundSync}
                onValueChange={(v) => save({ syncIntervalMinutes: Number(v) })}
                options={[5, 10, 15, 30, 60, 180, 720].map((n) => ({ value: String(n), label: n < 60 ? `Every ${n} minutes` : `Every ${n / 60} hour${n > 60 ? "s" : ""}` }))}
                className="w-44"
              />
            </Row>
            <Row title="Cache file contents" description="Enables offline viewing and full-text search of code. Uses a little disk space.">
              <Switch checked={s.cacheContents} onCheckedChange={(cacheContents) => save({ cacheContents })} />
            </Row>
            <Row title="Default landing page">
              <Select
                value={s.defaultPage}
                onValueChange={(defaultPage) => save({ defaultPage })}
                options={[
                  { value: "overview", label: "Overview" },
                  { value: "mine", label: "My Gists" },
                  { value: "starred", label: "Starred Gists" },
                  { value: "favorites", label: "Favorites" },
                  { value: "search", label: "Search" },
                ]}
                className="w-44"
              />
            </Row>
            <Row title="Native notifications" description="Only used for important events while GistDock is in the tray.">
              <Switch checked={s.notifications} onCheckedChange={(notifications) => save({ notifications })} />
            </Row>
          </Card>

          <Card title="Copy" id="copy">
            <Row title="One-click Copy on multi-file gists" description="What the Copy button does when a gist has several files.">
              <Select
                value={s.copyMultiFile}
                onValueChange={(v) => save({ copyMultiFile: v as Settings["copyMultiFile"] })}
                options={[
                  { value: "ask", label: "Ask which file" },
                  { value: "all", label: "Copy all files" },
                  { value: "first", label: "Copy the first file" },
                ]}
                className="w-48"
              />
            </Row>
            <Row
              title="“Copy all” file separators"
              description={
                s.copySeparator === "comment" ? (
                  <span>
                    e.g. <code className="font-mono"># ===== utils.py =====</code> using each language's comment syntax
                  </span>
                ) : (
                  <span>
                    e.g. <code className="font-mono">===== utils.py =====</code>
                  </span>
                )
              }
            >
              <Segmented
                value={s.copySeparator}
                onChange={(copySeparator) => save({ copySeparator })}
                options={[
                  { value: "comment", label: "As code comments" },
                  { value: "plain", label: "Plain" },
                ]}
              />
            </Row>
            <div className="py-3 text-[12px] text-muted-foreground">
              Copied content is always the complete, unmodified file — whitespace, tabs, line endings and special characters are preserved.
              Large files are fully downloaded before copying.
            </div>
          </Card>

          <Card title="Keyboard shortcuts" id="keyboard">
            {(Object.keys(DEFAULT_SHORTCUTS) as ShortcutAction[]).map((a) => (
              <Row key={a} title={SHORTCUT_LABELS[a]}>
                <div className="flex items-center gap-1">
                  <ShortcutRecorder
                    value={s.shortcuts[a] ?? DEFAULT_SHORTCUTS[a]}
                    onChange={(v) => save({ shortcuts: { ...s.shortcuts, [a]: normalizeShortcut(v) } })}
                    global={false}
                  />
                  {normalizeShortcut(s.shortcuts[a] ?? "") !== DEFAULT_SHORTCUTS[a] && (
                    <Button variant="ghost" size="icon-sm" aria-label="Reset" onClick={() => save({ shortcuts: { ...s.shortcuts, [a]: DEFAULT_SHORTCUTS[a] } })}>
                      <RotateCcwIcon />
                    </Button>
                  )}
                </div>
              </Row>
            ))}
            {conflicts.length > 0 && <p className="py-2 text-[12px] text-destructive">Conflicting shortcuts: {conflicts.join(", ")}</p>}
            <div className="pt-4 pb-1 text-[12px] font-medium text-muted-foreground">In gist lists (explorer, search, palette)</div>
            {LIST_KEYS.map((k) => (
              <Row key={k.keys} title={k.label}>
                <Kbd keys={k.keys} />
              </Row>
            ))}
            <Row title="Move through gists">
              <span className="flex items-center gap-1">
                <Kbd keys="ArrowUp" /> <Kbd keys="ArrowDown" />
              </span>
            </Row>
            <div className="pt-4 pb-1 text-[12px] font-medium text-muted-foreground">Fixed keys</div>
            {FIXED_SHORTCUTS.map((k) => (
              <Row key={k.keys} title={k.label}>
                <Kbd keys={k.keys} />
              </Row>
            ))}
            <div className="border-b py-3.5">
              <div className="flex items-center justify-between gap-6">
                <div>
                  <div className="text-[13.5px] font-medium">Global quick access</div>
                  <div className="mt-0.5 text-[12px] text-muted-foreground">
                    Press a hotkey from any app to open a small search window, pick a snippet and copy it. Focus returns to your app.
                  </div>
                </div>
                <Switch aria-label="Global quick access" checked={s.quickAccessEnabled} onCheckedChange={(quickAccessEnabled) => save({ quickAccessEnabled })} />
              </div>
              <div className="mt-3 flex items-center gap-3">
                <span className="text-[12px] text-muted-foreground">Hotkey</span>
                <ShortcutRecorder value={s.quickAccessShortcut} onChange={(quickAccessShortcut) => save({ quickAccessShortcut })} global />
              </div>
            </div>
          </Card>

          <Card title="Storage" id="storage">
            <Row
              title="Local cache"
              description={
                stats.data
                  ? `${stats.data.gists.toLocaleString()} gists · ${stats.data.filesCached.toLocaleString()} cached files (${formatBytes(stats.data.contentBytes)}) · database ${formatBytes(stats.data.dbBytes)}`
                  : "…"
              }
            >
              <Button variant="outline" onClick={clearCache}>
                <Trash2Icon /> Clear cache
              </Button>
            </Row>
            <Row
              title="Unsaved drafts"
              description={
                <>
                  {draftCounts.data ? `${draftCounts.data.mine} draft${draftCounts.data.mine === 1 ? "" : "s"} for this account` : "…"}
                  {draftCounts.data?.otherAccounts ? ` · ${draftCounts.data.otherAccounts} kept for other accounts` : ""}. Drafts are stored in
                  this PC's local database (protected by your Windows account, not encrypted) and are never included in backups. Clearing the
                  cache doesn't delete them.
                </>
              }
            >
              <Button variant="outline" onClick={deleteDrafts} disabled={!draftCounts.data?.mine}>
                <Trash2Icon /> Delete drafts
              </Button>
            </Row>
            <Row title="Activity history" description="Local log of copies, views, edits and syncs.">
              <Button variant="outline" onClick={clearActivity}>
                <Trash2Icon /> Clear history
              </Button>
            </Row>
            <Row title="Back up local metadata" description="Collections, tags, favorites and settings as a JSON file (no tokens).">
              <Button variant="outline" onClick={exportMeta}>
                <DownloadIcon /> Export…
              </Button>
            </Row>
            <Row title="Restore local metadata" description="Replace collections, tags and favorites from a backup file.">
              <Button variant="outline" onClick={importMeta}>
                <UploadIcon /> Restore…
              </Button>
            </Row>
            {info && (
              <div className="py-3 text-[12px] text-muted-foreground">
                Data folder: <code className="selectable font-mono">{info.dataDir}</code>
              </div>
            )}
          </Card>

          <Card title="Account" id="account">
            <div className="flex items-center gap-3 border-b py-4">
              <Avatar src={auth?.account?.avatarUrl} login={auth?.account?.login} size={44} />
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold">{auth?.account?.name || auth?.account?.login}</div>
                <div className="text-[12px] text-muted-foreground">@{auth?.account?.login}</div>
                <div className="mt-1 flex items-center gap-1.5 text-[12px]">
                  <span className={cn("size-2 rounded-full", auth?.state === "signed_in" ? "bg-emerald-500" : "bg-amber-500")} />
                  {auth?.state === "signed_in" ? "Connected" : "Authorization expired"}
                  <span className="text-muted-foreground">· {auth?.source === "gh_cli" ? "via GitHub CLI" : "via GitHub App"}</span>
                  {auth?.tokenExpiresAt && auth.state === "signed_in" && (
                    <span className="text-muted-foreground">· token renews automatically ({auth.canRefresh ? "refreshable" : "no refresh token"})</span>
                  )}
                </div>
              </div>
              {auth?.account?.htmlUrl && (
                <Button variant="ghost" size="sm" onClick={() => api.openExternal(auth.account!.htmlUrl).catch(reportError)}>
                  <ExternalLinkIcon /> Profile
                </Button>
              )}
            </div>
            <Row
              title="Synchronization"
              description={
                sync?.status.lastSyncedAt
                  ? `Last synced ${relativeTime(sync.status.lastSyncedAt)} (${formatDate(sync.status.lastSyncedAt, true)})`
                  : "Not synced yet"
              }
            >
              <Button variant="outline" onClick={() => syncNow.mutate(true)} disabled={syncNow.isPending || sync?.status.state === "syncing"}>
                <RefreshCwIcon className={cn(syncNow.isPending && "animate-spin")} /> Full sync
              </Button>
            </Row>
            <Row
              title="Reauthorize"
              description={
                auth?.source === "gh_cli"
                  ? "Connect again with GitHub CLI or a GitHub App (e.g. after `gh auth refresh` or to switch accounts)."
                  : "Run the GitHub sign-in again (e.g. after changing the app's permissions)."
              }
            >
              <Button variant="outline" onClick={() => useUi.getState().setReconnectOpen(true)}>
                <MousePointerClickIcon /> Reauthorize
              </Button>
            </Row>
            <Row
              title="GitHub App client ID"
              description={
                info?.buildClientId
                  ? "A client ID is built into this app. Set one here only to use your own GitHub App."
                  : "The public client ID of your GitHub App (see docs/GITHUB_APP_SETUP.md)."
              }
            >
              <div className="flex items-center gap-1.5">
                <Input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder={info?.buildClientId ? "(built-in)" : "Iv23li…"} className="w-48 font-mono text-[12px]" />
                <Button variant="outline" disabled={(clientId || null) === (s.githubClientId || null)} onClick={() => save({ githubClientId: clientId.trim() || null })}>
                  Save
                </Button>
              </div>
            </Row>
            <Row
              title="Sign out"
              description={
                auth?.source === "gh_cli"
                  ? "Disconnects GistDock from GitHub CLI. Your gh login is not changed. Local data is kept."
                  : "Removes the token from Windows Credential Manager. Local data is kept."
              }
            >
              <Button variant="outline" className="text-destructive" onClick={signOut}>
                <LogOutIcon /> Sign out
              </Button>
            </Row>
          </Card>

          <Card title="About" id="about">
            <Row title="GistDock" description="A local-first GitHub Gist manager. No telemetry; your data stays on this PC and GitHub.">
              <span className="text-[12px] text-muted-foreground">Version {info?.version}</span>
            </Row>
            <Row title="API rate limit" description="Remaining GitHub API requests for this hour.">
              <span className="text-[12px] text-muted-foreground tabular-nums">
                {sync?.rateLimit && sync.rateLimit.remaining >= 0 ? `${sync.rateLimit.remaining.toLocaleString()} / ${sync.rateLimit.limit.toLocaleString()}` : "—"}
              </span>
            </Row>
          </Card>
        </div>
      </div>
    </div>
  );
}
