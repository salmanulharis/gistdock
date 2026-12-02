import * as React from "react";
import { foldAll, unfoldAll } from "@codemirror/language";
import { openSearchPanel } from "@codemirror/search";
import {
  AArrowDownIcon,
  AArrowUpIcon,
  AlertTriangleIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  ListOrderedIcon,
  SearchIcon,
  TextSelectIcon,
  TypeIcon,
  WifiOffIcon,
  WrapTextIcon,
} from "lucide-react";
import type { Settings } from "@/lib/types";
import { cn, formatBytes } from "@/lib/utils";
import { fileLanguage } from "@/lib/gist";
import { isJsonFile, isMarkdownFile, isPlainTextFile } from "@/lib/languages";
import type { FileMode, Tab } from "@/lib/tabs";
import type { GistDetail, GistSummary } from "@/lib/types";
import { useSettings } from "@/stores/settings";
import { useWorkspace } from "@/stores/workspace";
import { useStatus } from "@/stores/status";
import { copyText } from "@/hooks/useCopy";
import { CodeMirror, type CodeMirrorHandle } from "../CodeMirror";
import { Markdown } from "../Markdown";
import { LangBadge } from "../common";
import { EditorStatusText } from "../shell/Chrome";
import { Button } from "../ui/button";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  MenuShortcut,
} from "../ui/menu";
import { Tooltip } from "../ui/misc";

function prettyJson(text: string): string | null {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return null;
  }
}

/** Underline-style file tabs (one per file), shared by the viewer and editor. */
export function FileTabs({
  files,
  active,
  onChange,
  dirty,
  trailing,
  className,
  single,
}: {
  files: { key: string; label: string; language: string | null; title?: string; deleted?: boolean; meta?: string }[];
  active: string;
  onChange: (key: string) => void;
  dirty?: Set<string>;
  trailing?: React.ReactNode;
  className?: string;
  /** One file: a quiet filename label instead of an underlined tab. */
  single?: boolean;
}) {
  if (single && files.length === 1) {
    const f = files[0];
    return (
      <div className={cn("flex h-full min-w-0 items-center gap-2.5 text-[13px] text-muted-foreground", className)} title={f.title ?? f.label}>
        <span className="selectable min-w-0 truncate font-mono text-[12.5px]">{f.label}</span>
        {f.meta && <span className="shrink-0">{f.meta}</span>}
      </div>
    );
  }
  return (
    <div className={cn("flex h-full min-w-0 items-stretch gap-4 overflow-x-auto [scrollbar-width:none]", className)} role="tablist" aria-label="Files">
      {files.map((f) => {
        const on = f.key === active;
        return (
          <button
            key={f.key}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(f.key)}
            className={cn(
              "flex shrink-0 items-center gap-[7px] px-0.5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              on && "text-foreground shadow-[inset_0_-2px_0_var(--primary)]",
              f.deleted && "line-through opacity-60",
            )}
            title={f.title ?? f.label}
          >
            {files.length > 1 && <LangBadge language={f.language} />}
            <span className={cn("max-w-[16rem] truncate font-mono text-[12.5px]", on && files.length === 1 && "font-medium")}>{f.label}</span>
            {f.meta && <span className="text-[12px] font-normal text-muted-foreground">{f.meta}</span>}
            {dirty?.has(f.key) && <span className="size-1.5 rounded-full bg-warning" aria-label="modified" />}
          </button>
        );
      })}
      {trailing}
    </div>
  );
}

/** Small segmented switch (Raw | Preview | Code …). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { key: T; label: string; title?: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="inline-flex shrink-0 rounded-md bg-chip p-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          role="radio"
          aria-checked={value === o.key}
          title={o.title}
          onClick={() => onChange(o.key)}
          className={cn(
            "h-[26px] rounded-[5px] px-[9px] text-[12.5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            value === o.key && "bg-background font-semibold text-foreground shadow-xs",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Preview width (1.2.1): Narrow 600, Comfortable 680, Wide 860 (default), Full. Left-aligned under the header. */
export const READING_WIDTHS: Record<Settings["readingWidth"], number | null> = { narrow: 600, comfortable: 680, wide: 860, full: null };

/**
 * Left-aligned, full-width wrapper with the reader's side padding. The padding
 * comes from `--reader-pad` (20 px in a narrow reader area, 28 px otherwise),
 * set on the reader container in GistTab.
 */
export function ReaderColumn({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("reader-col w-full px-[var(--reader-pad,28px)]", className)}>{children}</div>;
}

/** Preview width and font, shared by the reader's View options menu. */
export function ReadingMenuItems() {
  const s = useSettings((x) => x.settings);
  const update = useSettings((x) => x.update);
  return (
    <>
      <DropdownMenuLabel>Preview width</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={s.readingWidth} onValueChange={(v) => void update({ readingWidth: v as Settings["readingWidth"] })}>
        <DropdownMenuRadioItem value="narrow" onSelect={(e) => e.preventDefault()}>
          Narrow <span className="ml-auto text-[12px] text-muted-foreground">600 px</span>
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="comfortable" onSelect={(e) => e.preventDefault()}>
          Comfortable <span className="ml-auto text-[12px] text-muted-foreground">680 px</span>
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="wide" onSelect={(e) => e.preventDefault()}>
          Wide <span className="ml-auto text-[12px] text-muted-foreground">860 px</span>
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="full" onSelect={(e) => e.preventDefault()}>
          Full width
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuLabel>Preview font</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={s.readingFont} onValueChange={(v) => void update({ readingFont: v as Settings["readingFont"] })}>
        <DropdownMenuRadioItem value="sans" onSelect={(e) => e.preventDefault()}>
          Segoe UI
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="serif" onSelect={(e) => e.preventDefault()}>
          <span style={{ fontFamily: "var(--font-serif)" }}>Serif</span>
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </>
  );
}

/** Controls the viewer hands to the gist header (which stays fixed above the content). */
export interface ViewControls {
  /** Raw · Preview · Code switch. */
  segmented: React.ReactNode;
  /** Copy selection, word wrap and monospace toggles, shown beside the switch. */
  tools: React.ReactNode;
  /** View options for the ⋯ menu. */
  menu: React.ReactNode;
}

function countOccurrences(hay: string, needle: string): number {
  if (!needle) return 0;
  let n = 0;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) n++;
  return n;
}

/** The k-th occurrence (0-based) of a lower-case needle in the text of `root`, as a Range (may span elements). */
function findTextRange(root: Element, needle: string, k: number): Range | null {
  if (!needle) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  const starts: number[] = [];
  let text = "";
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push(n as Text);
    starts.push(text.length);
    text += (n as Text).data;
  }
  const hay = text.toLowerCase();
  if (hay.length !== text.length || !nodes.length) return null; // case mapping changed lengths; offsets would be wrong
  let at = -1;
  for (let i = 0, from = 0; i <= k; i++) {
    at = hay.indexOf(needle, from);
    if (at < 0) return null;
    from = at + needle.length;
  }
  const locate = (pos: number, end: boolean) => {
    let i = nodes.length - 1;
    while (i > 0 && (end ? starts[i] >= pos : starts[i] > pos)) i--;
    return [nodes[i], pos - starts[i]] as const;
  };
  const [sn, so] = locate(at, false);
  const [en, eo] = locate(at + needle.length, true);
  const r = document.createRange();
  r.setStart(sn, so);
  r.setEnd(en, eo);
  return r;
}

/** Search-match highlight in Preview (CSS Custom Highlight API: the rendered text is not changed). */
function showHit(range: Range | null) {
  const reg = (globalThis.CSS as unknown as { highlights?: Map<string, unknown> } | undefined)?.highlights;
  const H = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!reg || !H) return;
  if (range) reg.set("gd-search-hit", new H(range));
  else reg.delete("gd-search-hit");
}

export function GistViewer({
  tab,
  summary,
  detail,
  active,
  header,
}: {
  tab: Tab;
  summary: GistSummary;
  detail: GistDetail;
  active: boolean;
  /** Title, caption and toolbar: fixed above the content in every view. */
  header?: (view: ViewControls) => React.ReactNode;
}) {
  const settings = useSettings((s) => s.settings);
  const update = useSettings((s) => s.update);
  const ws = useWorkspace.getState();
  const [hasSel, setHasSel] = React.useState(false);
  const cm = React.useRef<CodeMirrorHandle>(null);
  // Scroll/selection: debounced while scrolling, committed at once on unmount.
  const viewTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const onViewState = (filename: string) => (v: { scrollTop: number; anchor: number; head: number }, final: boolean) => {
    clearTimeout(viewTimer.current);
    if (final) useWorkspace.getState().setFileView(tab.id, filename, v);
    else viewTimer.current = setTimeout(() => useWorkspace.getState().setFileView(tab.id, filename, v), 500);
  };

  const file = detail.files.find((f) => f.filename === tab.activeFile) ?? detail.files[0];
  const lang = file ? fileLanguage(file) : null;
  const isMd = file ? isMarkdownFile(file.filename, lang) : false;
  const isPlain = file ? !isMd && isPlainTextFile(file.filename, lang) : false;
  const isJson = file ? isJsonFile(file.filename, lang) : false;
  const fileView = file ? tab.files[file.filename] : undefined;
  const jumpHere = tab.jump && file && tab.jump.file === file.filename ? tab.jump : undefined;
  // Raw: the file exactly as stored (plain CodeMirror: no highlighting, gutter or formatting).
  // Preview: rendered Markdown (Markdown files only). Code: highlighting, line numbers, folding.
  // A view picked for a file is kept per tab; otherwise the default for its type applies.
  const defaultMode: FileMode = isMd ? (settings.markdownView === "preview" ? "preview" : "raw") : isPlain ? "raw" : "code";
  let mode: FileMode = fileView?.mode ?? defaultMode;
  if (mode === "preview" && !isMd) mode = "raw";
  if (mode === "formatted" && (!isJson || jumpHere)) mode = "code"; // a match's line refers to the original text
  const setMode = (m: FileMode) => file && ws.setFileView(tab.id, file.filename, { mode: m, scrollTop: 0 });

  const content = file?.content ?? "";
  const formatted = React.useMemo(() => (isJson && mode === "formatted" ? prettyJson(content) : null), [isJson, mode, content]);
  const shown = mode === "formatted" && formatted !== null ? formatted : content;
  const editorThemeCls = settings.editorTheme === "light" ? "editor-light" : settings.editorTheme === "dark" ? "editor-dark" : "";
  const setEditorStatus = useStatus((s) => s.setEditor);
  const inEditor = mode !== "preview"; // CodeMirror: Raw, Code, Formatted
  const codeMode = mode === "code" || mode === "formatted";

  React.useEffect(() => {
    if (!active) return;
    if (!codeMode || !file) setEditorStatus(null);
    return () => setEditorStatus(null);
  }, [active, codeMode, file, setEditorStatus]);

  // Preview scrolls below the fixed header; its position is kept per file, like the editor's.
  const readScroller = React.useRef<HTMLDivElement>(null);
  const readTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const readKey = `${file?.filename}:${mode}`;
  React.useLayoutEffect(() => {
    if (mode !== "preview" || !readScroller.current) return;
    readScroller.current.scrollTop = fileView?.scrollTop ?? 0;
  }, [readKey]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => () => clearTimeout(readTimer.current), []);

  // A search match opened in Preview: highlight the same occurrence in the
  // rendered text and scroll to it. If it is not visible as text there (inside
  // a link target or raw HTML, or a regex search), the file switches to Raw,
  // where the editor places the match exactly.
  React.useEffect(() => {
    if (mode !== "preview" || !jumpHere || !file) return;
    const scroller = readScroller.current;
    const root = scroller?.querySelector("article");
    const q = (jumpHere.query ?? "").trim().toLowerCase();
    let range: Range | null = null;
    if (scroller && root && q) {
      const lines = content.split(/\r\n|\r|\n/);
      const before = lines.slice(0, Math.max(0, jumpHere.line - 1)).join("\n").toLowerCase();
      const onLine = (lines[jumpHere.line - 1] ?? "").toLowerCase().slice(0, jumpHere.column ?? 0);
      const k = countOccurrences(before, q) + countOccurrences(onLine, q);
      range = findTextRange(root, q, k) ?? findTextRange(root, q, 0);
    }
    if (!range || !scroller) {
      ws.setFileView(tab.id, file.filename, { mode: "raw" });
      return;
    }
    showHit(range);
    const r = range.getBoundingClientRect();
    const s = scroller.getBoundingClientRect();
    scroller.scrollTop += r.top - s.top - scroller.clientHeight / 3;
    ws.update(tab.id, { jump: undefined });
  }, [jumpHere?.nonce, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => () => showHit(null), [file?.filename, mode]);

  const multi = detail.files.length > 1;
  const wrapOn = codeMode ? settings.wordWrap : settings.rawWrap;
  const toggleWrap = () => void update(codeMode ? { wordWrap: !settings.wordWrap } : { rawWrap: !settings.rawWrap });
  const setFont = (d: number) => update({ codeFontSize: Math.min(24, Math.max(10, settings.codeFontSize + d)) });
  const viewOptions = [
    { key: "raw" as FileMode, label: "Raw", title: "The file exactly as stored: no formatting, highlighting or line numbers" },
    ...(isMd ? [{ key: "preview" as FileMode, label: "Preview", title: "Rendered Markdown" }] : []),
    { key: "code" as FileMode, label: "Code", title: "Syntax highlighting, line numbers and folding" },
    ...(isJson ? [{ key: "formatted" as FileMode, label: "Formatted", title: "Pretty-printed JSON (display only)" }] : []),
  ];
  const readable = !!file && file.content !== null;

  const view: ViewControls = {
    segmented: file ? <Segmented label="View" value={mode} options={viewOptions} onChange={setMode} /> : null,
    tools: readable ? (
      <div className="flex shrink-0 items-center gap-0.5">
        {inEditor && hasSel && (
          <Tooltip content="Copy selected text" shortcut="Ctrl+C">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Copy selected text"
              onClick={() => {
                const t = cm.current?.selectionText();
                if (t) copyText(t, summary.id, "Copied selection");
              }}
            >
              <TextSelectIcon />
            </Button>
          </Tooltip>
        )}
        {inEditor && (
          <Tooltip content={wrapOn ? "Turn off word wrap" : "Wrap long lines"}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Word wrap"
              aria-pressed={wrapOn}
              className={cn("text-muted-foreground", wrapOn && "bg-row-selected text-foreground")}
              onClick={toggleWrap}
            >
              <WrapTextIcon />
            </Button>
          </Tooltip>
        )}
        {mode === "raw" && (
          <Tooltip content={settings.readingMono ? "Use the proportional font" : "Use a monospace font (keeps columns lined up)"}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Monospace font"
              aria-pressed={settings.readingMono}
              className={cn("text-muted-foreground", settings.readingMono && "bg-row-selected text-foreground")}
              onClick={() => void update({ readingMono: !settings.readingMono })}
            >
              <TypeIcon />
            </Button>
          </Tooltip>
        )}
      </div>
    ) : null,
    menu: (
      <>
        {inEditor && (
          <>
            <DropdownMenuItem onSelect={() => setTimeout(() => cm.current?.view && openSearchPanel(cm.current.view), 0)}>
              <SearchIcon /> Find in file <MenuShortcut>Ctrl+F</MenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {/* Options for the current view only (all of them are in Settings → Reading). */}
        {mode === "raw" && (
          <>
            <DropdownMenuLabel>Raw view</DropdownMenuLabel>
            <DropdownMenuCheckboxItem checked={settings.readingMono} onCheckedChange={(v) => update({ readingMono: !!v })} onSelect={(e) => e.preventDefault()}>
              <TypeIcon /> Monospace font
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={settings.rawWrap} onCheckedChange={(v) => update({ rawWrap: !!v })} onSelect={(e) => e.preventDefault()}>
              <WrapTextIcon /> Wrap long lines
            </DropdownMenuCheckboxItem>
          </>
        )}
        {mode === "preview" && <ReadingMenuItems />}
        {codeMode && (
          <>
            <DropdownMenuLabel>Code view</DropdownMenuLabel>
            <DropdownMenuCheckboxItem checked={settings.wordWrap} onCheckedChange={(v) => update({ wordWrap: !!v })} onSelect={(e) => e.preventDefault()}>
              <WrapTextIcon /> Word wrap
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={settings.lineNumbers} onCheckedChange={(v) => update({ lineNumbers: !!v })} onSelect={(e) => e.preventDefault()}>
              <ListOrderedIcon /> Line numbers
            </DropdownMenuCheckboxItem>
            <DropdownMenuItem onSelect={() => cm.current?.view && foldAll(cm.current.view)}>
              <ChevronsDownUpIcon /> Collapse all blocks
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => cm.current?.view && unfoldAll(cm.current.view)}>
              <ChevronsUpDownIcon /> Expand all blocks
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={(e) => {
            e.preventDefault();
            setFont(-1);
          }}
        >
          <AArrowDownIcon /> Smaller text
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={(e) => {
            e.preventDefault();
            setFont(1);
          }}
        >
          <AArrowUpIcon /> Larger text <MenuShortcut>{settings.codeFontSize}px</MenuShortcut>
        </DropdownMenuItem>
      </>
    ),
  };
  const head = header?.(view);

  if (!file)
    return (
      <div className="flex h-full min-h-0 flex-col">
        {head}
        <ReaderColumn>
          <p className="py-6 text-[13px] text-muted-foreground">This gist has no files.</p>
        </ReaderColumn>
      </div>
    );

  // File tabs for multi-file gists (the same in every view); in Code view also
  // the file name and cursor position for a single file.
  const fileRow =
    multi || codeMode ? (
      <div className="flex h-[36px] shrink-0 items-stretch gap-3 border-b px-[var(--reader-pad,28px)]">
        <FileTabs
          files={detail.files.map((f) => ({
            key: f.filename,
            label: f.filename,
            language: fileLanguage(f),
            title: `${f.filename} · ${formatBytes(f.size)}`,
            meta: multi ? undefined : formatBytes(f.size),
          }))}
          active={file.filename}
          onChange={(f) => ws.setActiveFile(tab.id, f)}
          className="flex-1"
          single={!multi}
        />
        {codeMode && (
          <div className="flex shrink-0 items-center">
            <EditorStatusText className="hidden @min-[760px]:inline-flex" />
          </div>
        )}
      </div>
    ) : null;

  const notice = (detail.offline || detail.stale || file.truncated || file.tooLarge || file.binary || detail.summary.truncated) && (
    <div className="mx-[var(--reader-pad,28px)] mt-3 flex shrink-0 items-start gap-2 rounded-md bg-warning/10 px-3 py-2 text-[12.5px] text-foreground">
      {detail.offline ? <WifiOffIcon className="mt-0.5 size-3.5 shrink-0 text-warning" /> : <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />}
      <span>
        {detail.offline && "Offline — showing the cached version. "}
        {detail.stale && !detail.offline && "Showing the cached version; refresh to update. "}
        {file.binary && "This is a binary file and can't be displayed or copied as text. "}
        {file.tooLarge && "This file is larger than 10 MB; GitHub only serves it through git (clone the gist). "}
        {file.truncated && !file.tooLarge && "Only part of this file could be downloaded. Copy is disabled until the full file loads. "}
        {detail.summary.truncated && "This gist has more than 300 files; GitHub's API does not list them all."}
      </span>
    </div>
  );

  const previewMax = READING_WIDTHS[settings.readingWidth] ?? null;
  const sizeVar = { ["--code-size" as string]: `${settings.codeFontSize}px` };
  let body: React.ReactNode;
  if (file.content === null) {
    body = (
      <ReaderColumn>
        <p className="py-6 text-[13px] text-muted-foreground">{file.binary ? "Binary file." : "Content not available offline."}</p>
      </ReaderColumn>
    );
  } else if (mode === "preview") {
    body = (
      <div
        ref={readScroller}
        data-reader-scroll
        tabIndex={-1}
        data-reading-width={settings.readingWidth}
        data-reading-font={settings.readingFont}
        className="reader-col min-h-0 flex-1 overflow-y-auto outline-none"
        style={sizeVar}
        onScroll={() => {
          clearTimeout(readTimer.current);
          readTimer.current = setTimeout(() => {
            if (readScroller.current) useWorkspace.getState().setFileView(tab.id, file.filename, { scrollTop: readScroller.current.scrollTop });
          }, 400);
        }}
      >
        <article
          className="reading px-[var(--reader-pad,28px)] pt-[18px] pb-16"
          style={previewMax ? { maxWidth: `calc(${previewMax}px + 2 * var(--reader-pad, 28px))` } : undefined}
        >
          <Markdown source={content} />
        </article>
      </div>
    );
  } else {
    body = (
      <div
        className={cn("min-h-0 flex-1", mode === "raw" ? cn("cm-raw", settings.readingMono && "cm-raw-mono") : cn("cm-code bg-code", editorThemeCls))}
        style={sizeVar}
      >
        <CodeMirror
          ref={cm}
          key={`${file.filename}:${mode}`}
          stateKey={`v:${summary.id}:${file.filename}:${mode}`}
          value={shown}
          filename={file.filename}
          language={lang}
          wrap={wrapOn}
          lineNumbers={settings.lineNumbers && codeMode}
          plain={mode === "raw"}
          onSelectionChange={setHasSel}
          initialView={fileView}
          onViewState={onViewState(file.filename)}
          jump={jumpHere}
          onJumpApplied={() => useWorkspace.getState().update(tab.id, { jump: undefined })}
          onCursor={(c) => active && codeMode && setEditorStatus({ ...c, language: lang })}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {head}
      {fileRow}
      {notice}
      {body}
      {mode === "formatted" && formatted === null && (
        <p className="shrink-0 border-t px-[var(--reader-pad,28px)] py-1 text-[12px] text-muted-foreground">Not valid JSON — showing the original text.</p>
      )}
    </div>
  );
}
