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
  SlidersHorizontalIcon,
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
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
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

/** Small two/three-way segmented switch (Reading | Code …). */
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
    <div className="inline-flex shrink-0 rounded-md bg-accent p-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          role="radio"
          aria-checked={value === o.key}
          title={o.title}
          onClick={() => onChange(o.key)}
          className={cn(
            "h-6 rounded-[5px] px-2.5 text-[12.5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            value === o.key && "bg-background font-medium text-foreground shadow-[0_0_0_1px_var(--border)]",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Plain text as a document: proportional font (or the code font), wrapped,
 * with every line break, blank line, tab and space kept. Display only — copy
 * actions always use the stored bytes.
 */
function PlainReading({ text, mono }: { text: string; mono: boolean }) {
  // CR is normalized for display only (the DOM would show CRLF as an extra gap).
  const shown = React.useMemo(() => text.replace(/\r\n?/g, "\n"), [text]);
  return (
    <pre
      className={cn(
        "selectable m-0 break-words whitespace-pre-wrap text-foreground",
        mono ? "no-ligatures font-mono text-[length:var(--code-size)] leading-[1.6]" : "reading-text",
      )}
      style={{ tabSize: 4 }}
    >
      {shown}
    </pre>
  );
}

/** Reading width: Narrow ~720 px, Comfortable ~900 px (default), Full width. Text stays left-aligned. */
export const READING_WIDTHS: Record<Settings["readingWidth"], number | null> = { narrow: 720, comfortable: 900, full: null };

/** The reader's column: left-aligned, responsive, never a narrow centered chat column. */
export function ReaderColumn({ children, className, flex }: { children: React.ReactNode; className?: string; flex?: boolean }) {
  const width = useSettings((s) => s.settings.readingWidth);
  const font = useSettings((s) => s.settings.readingFont);
  const content = READING_WIDTHS[width] ?? null;
  return (
    <div
      data-reading-width={width}
      data-reading-font={font}
      className={cn("reader-col w-full px-6 lg:px-12", flex && "flex h-full min-h-0 flex-col", className)}
      style={content ? { maxWidth: content + 96 } : undefined}
    >
      {children}
    </div>
  );
}

/** Reading width and font, shared by the reader's View options menu. */
export function ReadingMenuItems() {
  const s = useSettings((x) => x.settings);
  const update = useSettings((x) => x.update);
  return (
    <>
      <DropdownMenuLabel>Reading width</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={s.readingWidth} onValueChange={(v) => void update({ readingWidth: v as Settings["readingWidth"] })}>
        <DropdownMenuRadioItem value="narrow" onSelect={(e) => e.preventDefault()}>
          Narrow <span className="ml-auto text-[12px] text-muted-foreground">~720 px</span>
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="comfortable" onSelect={(e) => e.preventDefault()}>
          Comfortable <span className="ml-auto text-[12px] text-muted-foreground">~900 px</span>
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="full" onSelect={(e) => e.preventDefault()}>
          Full width
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuLabel>Reading font</DropdownMenuLabel>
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
  /** Title and toolbar: part of the document in Reading view, fixed above Code view. */
  header?: React.ReactNode;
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
  const readable = isMd || isPlain;
  const isJson = file ? isJsonFile(file.filename, lang) : false;
  const fileView = file ? tab.files[file.filename] : undefined;
  const jumpHere = tab.jump && file && tab.jump.file === file.filename ? tab.jump : undefined;
  // Reading view: rendered Markdown / wrapped plain text; for code files it is
  // the plain wrapped text ("raw"). Code view: syntax-highlighted editor.
  const readingMode: FileMode = readable ? "preview" : "raw";
  let mode: FileMode = fileView?.mode ?? (readable && !jumpHere ? "preview" : "code");
  if (readable && mode === "raw") mode = "preview";
  if (!readable && mode === "preview") mode = "raw";
  const setMode = (m: FileMode) => file && ws.setFileView(tab.id, file.filename, { mode: m, scrollTop: 0 });

  const content = file?.content ?? "";
  const formatted = React.useMemo(() => (isJson && mode === "formatted" ? prettyJson(content) : null), [isJson, mode, content]);
  const shown = mode === "formatted" && formatted !== null ? formatted : content;
  const editorThemeCls = settings.editorTheme === "light" ? "editor-light" : settings.editorTheme === "dark" ? "editor-dark" : "";
  const setEditorStatus = useStatus((s) => s.setEditor);

  React.useEffect(() => {
    if (!active) return;
    if (mode === "preview" || !file) setEditorStatus(null);
    return () => setEditorStatus(null);
  }, [active, mode, file, setEditorStatus]);

  // Reading view: the whole page (title, toolbar, text) scrolls as one document;
  // its position is kept per file, like the code view's.
  const readScroller = React.useRef<HTMLDivElement>(null);
  const readTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const readKey = `${file?.filename}:${mode}`;
  React.useLayoutEffect(() => {
    if (mode !== "preview" || !readScroller.current) return;
    readScroller.current.scrollTop = fileView?.scrollTop ?? 0;
  }, [readKey]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => () => clearTimeout(readTimer.current), []);

  if (!file)
    return (
      <ReaderColumn>
        {header}
        <p className="py-6 text-[13px] text-muted-foreground">This gist has no files.</p>
      </ReaderColumn>
    );

  const setFont = (d: number) => update({ codeFontSize: Math.min(24, Math.max(10, settings.codeFontSize + d)) });
  const inEditor = mode !== "preview";
  const codeMode = mode === "code" || mode === "formatted";
  const viewOptions = [
    { key: readingMode, label: "Reading", title: readable ? (isMd ? "Rendered Markdown" : "Wrapped text, formatting kept") : "Plain wrapped text" },
    { key: "code" as FileMode, label: "Code", title: "Syntax highlighting and line numbers" },
    ...(isJson ? [{ key: "formatted" as FileMode, label: "Formatted", title: "Pretty-printed JSON (display only)" }] : []),
  ];

  const fileRow = (
    <div className="flex h-[42px] shrink-0 items-stretch gap-3 border-y">
      <FileTabs
        files={detail.files.map((f) => ({
          key: f.filename,
          label: f.filename,
          language: fileLanguage(f),
          title: `${f.filename} · ${formatBytes(f.size)}`,
          meta: detail.files.length === 1 ? formatBytes(f.size) : undefined,
        }))}
        active={file.filename}
        onChange={(f) => ws.setActiveFile(tab.id, f)}
        className="flex-1"
        single={detail.files.length === 1}
      />
      <div className="flex shrink-0 items-center gap-1 pb-px">
        {inEditor && <EditorStatusText className="mr-1 hidden lg:inline-flex" />}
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
        {codeMode && (
          <Tooltip content={settings.wordWrap ? "Disable word wrap" : "Word wrap"}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Word wrap"
              aria-pressed={settings.wordWrap}
              className={cn("text-muted-foreground", settings.wordWrap && "bg-accent text-foreground")}
              onClick={() => update({ wordWrap: !settings.wordWrap })}
            >
              <WrapTextIcon />
            </Button>
          </Tooltip>
        )}
        {isPlain && mode === "preview" && (
          <Tooltip content={settings.readingMono ? "Use the proportional font" : "Monospace — keeps aligned columns and ASCII tables lined up"}>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Monospace"
              aria-pressed={settings.readingMono}
              className={cn("h-7 gap-1 px-2 text-[12.5px] font-normal text-muted-foreground", settings.readingMono && "bg-accent text-foreground")}
              onClick={() => update({ readingMono: !settings.readingMono })}
            >
              <TypeIcon className="size-3.5" /> Monospace
            </Button>
          </Tooltip>
        )}
        <DropdownMenu>
          <Tooltip content="View options">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="View options" className="text-muted-foreground">
                <SlidersHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-60">
            {inEditor && (
              <>
                <DropdownMenuItem onSelect={() => setTimeout(() => cm.current?.view && openSearchPanel(cm.current.view), 0)}>
                  <SearchIcon /> Find in file <MenuShortcut>Ctrl+F</MenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <ReadingMenuItems />
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Code view</DropdownMenuLabel>
            <DropdownMenuCheckboxItem checked={settings.wordWrap} onCheckedChange={(v) => update({ wordWrap: !!v })}>
              <WrapTextIcon /> Word wrap
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={settings.lineNumbers} onCheckedChange={(v) => update({ lineNumbers: !!v })}>
              <ListOrderedIcon /> Line numbers
            </DropdownMenuCheckboxItem>
            {codeMode && (
              <>
                <DropdownMenuItem onSelect={() => cm.current?.view && foldAll(cm.current.view)}>
                  <ChevronsDownUpIcon /> Collapse all blocks
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => cm.current?.view && unfoldAll(cm.current.view)}>
                  <ChevronsUpDownIcon /> Expand all blocks
                </DropdownMenuItem>
              </>
            )}
            {isPlain && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Reading view</DropdownMenuLabel>
                <DropdownMenuCheckboxItem checked={settings.readingMono} onCheckedChange={(v) => update({ readingMono: !!v })}>
                  <TypeIcon /> Monospace for plain text
                </DropdownMenuCheckboxItem>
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
          </DropdownMenuContent>
        </DropdownMenu>
        <Segmented label="View" value={mode} options={viewOptions} onChange={setMode} />
      </div>
    </div>
  );

  if (mode === "preview" && file.content !== null) {
    return (
      <div
        ref={readScroller}
        data-reader-scroll
        tabIndex={-1}
        className="h-full overflow-y-auto outline-none"
        style={{ ["--code-size" as string]: `${settings.codeFontSize}px` }}
        onScroll={() => {
          clearTimeout(readTimer.current);
          readTimer.current = setTimeout(() => {
            if (readScroller.current) useWorkspace.getState().setFileView(tab.id, file.filename, { scrollTop: readScroller.current.scrollTop });
          }, 400);
        }}
      >
        <ReaderColumn className="pb-16">
          {header}
          <div className="mt-[18px]">{fileRow}</div>
          {(detail.offline || detail.stale || file.truncated || file.tooLarge || file.binary || detail.summary.truncated) && (
            <div className="mt-3 flex shrink-0 items-start gap-2 rounded-md bg-warning/10 px-3 py-2 text-[12.5px] text-foreground">
              {detail.offline ? <WifiOffIcon className="mt-0.5 size-3.5 shrink-0 text-warning" /> : <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />}
              <span>
                {detail.offline && "Offline — showing the cached version. "}
                {detail.stale && "This gist changed on GitHub since it was cached; copying is disabled until it can be refreshed. "}
                {file.binary && "This is a binary file and can't be displayed or copied as text. "}
                {file.tooLarge && "This file is larger than 10 MB; GitHub only serves it through git (clone the gist). "}
                {file.truncated && !file.tooLarge && "Only part of this file could be downloaded. Copy is disabled until the full file loads. "}
                {detail.summary.truncated && "This gist has more than 300 files; GitHub's API does not list them all."}
              </span>
            </div>
          )}
          <div className="pt-[22px]">
            {isMd ? (
              <article className="reading">
                <Markdown source={content} />
              </article>
            ) : (
              <PlainReading text={content} mono={settings.readingMono} />
            )}
          </div>
        </ReaderColumn>
      </div>
    );
  }

  return (
    <ReaderColumn flex>
      {header}
      <div className="mt-[18px]">{fileRow}</div>
      {(detail.offline || detail.stale || file.truncated || file.tooLarge || file.binary || detail.summary.truncated) && (
        <div className="mt-3 flex shrink-0 items-start gap-2 rounded-md bg-warning/10 px-3 py-2 text-[12.5px] text-foreground">
          {detail.offline ? <WifiOffIcon className="mt-0.5 size-3.5 shrink-0 text-warning" /> : <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0 text-warning" />}
          <span>
            {detail.offline && "Offline — showing the cached version. "}
            {detail.stale && "This gist changed on GitHub since it was cached; copying is disabled until it can be refreshed. "}
            {file.binary && "This is a binary file and can't be displayed or copied as text. "}
            {file.tooLarge && "This file is larger than 10 MB; GitHub only serves it through git (clone the gist). "}
            {file.truncated && !file.tooLarge && "Only part of this file could be downloaded. Copy is disabled until the full file loads. "}
            {detail.summary.truncated && "This gist has more than 300 files; GitHub's API does not list them all."}
          </span>
        </div>
      )}
      <div
        className={cn("mt-2 min-h-0 flex-1", inEditor && "bg-code", inEditor && editorThemeCls)}
        style={{ ["--code-size" as string]: `${settings.codeFontSize}px` }}
      >
        {file.content === null ? (
          <p className="py-6 text-[13px] text-muted-foreground">{file.binary ? "Binary file." : "Content not available offline."}</p>
        ) : (
          <CodeMirror
            ref={cm}
            key={`${file.filename}:${mode}`}
            stateKey={`v:${summary.id}:${file.filename}:${mode}`}
            value={shown}
            filename={file.filename}
            language={lang}
            wrap={settings.wordWrap || mode === "raw"}
            lineNumbers={settings.lineNumbers && mode !== "raw"}
            plain={mode === "raw"}
            onSelectionChange={setHasSel}
            initialView={fileView}
            onViewState={onViewState(file.filename)}
            jump={jumpHere}
            onJumpApplied={() => useWorkspace.getState().update(tab.id, { jump: undefined })}
            onCursor={(c) => active && setEditorStatus({ ...c, language: lang })}
          />
        )}
      </div>
      {mode === "formatted" && formatted === null && (
        <p className="border-t py-1 text-[12px] text-muted-foreground">Not valid JSON — showing the original text.</p>
      )}
    </ReaderColumn>
  );
}
