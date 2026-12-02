import * as React from "react";
import { Compartment, EditorSelection, EditorState, type Extension, type StateEffect } from "@codemirror/state";
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { SearchQuery, highlightSelectionMatches, search, searchKeymap, setSearchQuery } from "@codemirror/search";
import { classHighlighter } from "@lezer/highlight";
import { loadLanguage } from "@/lib/highlight";
import { cn } from "@/lib/utils";

/** Keep CRLF files CRLF: CodeMirror would otherwise normalize to LF on save. */
function separatorFor(text: string): Extension {
  return text.includes("\r\n") ? EditorState.lineSeparator.of("\r\n") : [];
}

// Module-level compartments so saved EditorStates can be reused by new views.
const C = {
  lang: new Compartment(),
  wrap: new Compartment(),
  lines: new Compartment(),
  editable: new Compartment(),
  sep: new Compartment(),
};

/** Callbacks per live view: listeners inside cached states must reach the
 *  *current* component instance, not the one that created the state. */
type Callbacks = {
  onChange?: (value: string) => void;
  onSelectionChange?: (hasSelection: boolean) => void;
  onCursor?: (info: { line: number; column: number; selection: number; eol: "CRLF" | "LF" }) => void;
};
const viewCallbacks = new WeakMap<EditorView, { current: Callbacks }>();

/** Recently used editor states (keeps undo history across tab switches). */
const stateCache = new Map<string, EditorState>();
const STATE_CACHE_MAX = 12;
function cacheState(key: string, st: EditorState) {
  stateCache.delete(key);
  stateCache.set(key, st);
  while (stateCache.size > STATE_CACHE_MAX) stateCache.delete(stateCache.keys().next().value!);
}
export function dropCachedState(prefix: string) {
  for (const k of [...stateCache.keys()]) if (k.startsWith(prefix)) stateCache.delete(k);
}

export interface CodeMirrorHandle {
  view: EditorView | null;
  selectionText: () => string;
}

export interface ViewState {
  scrollTop: number;
  anchor: number;
  head: number;
}

export interface Jump {
  line: number;
  column?: number;
  length?: number;
  query?: string;
  nonce: number;
}

interface Props {
  value: string;
  filename: string;
  language?: string | null;
  editable?: boolean;
  wrap?: boolean;
  lineNumbers?: boolean;
  plain?: boolean;
  onChange?: (value: string) => void;
  onSelectionChange?: (hasSelection: boolean) => void;
  className?: string;
  autoFocus?: boolean;
  /** Key for caching the EditorState (undo history) across unmounts. */
  stateKey?: string;
  initialView?: Partial<ViewState>;
  /** `final` is true for the last report before the view is destroyed. */
  onViewState?: (v: ViewState, final: boolean) => void;
  jump?: Jump;
  /** Called once the jump target has been selected and scrolled into view. */
  onJumpApplied?: () => void;
  onCursor?: (info: { line: number; column: number; selection: number; eol: "CRLF" | "LF" }) => void;
}

/** Raw view (`plain`): no gutter at all — no line numbers, no fold markers. */
function gutter(on: boolean, plain = false): Extension {
  if (plain) return [];
  return on ? [lineNumbers(), foldGutter(), highlightActiveLineGutter()] : [foldGutter()];
}

/**
 * CodeMirror 6 wrapper. Read-only by default (selection, Ctrl+C, Ctrl+F search
 * and folding work). Language support is loaded lazily per file type.
 */
export const CodeMirror = React.forwardRef<CodeMirrorHandle, Props>(function CodeMirror(
  {
    value,
    filename,
    language,
    editable = false,
    wrap = false,
    lineNumbers: showLines = true,
    plain = false,
    onChange,
    onSelectionChange,
    className,
    autoFocus,
    stateKey,
    initialView,
    onViewState,
    jump,
    onCursor,
    onJumpApplied,
  },
  ref,
) {
  const host = React.useRef<HTMLDivElement>(null);
  const viewRef = React.useRef<EditorView | null>(null);
  const cb = React.useRef({ onChange, onSelectionChange, onViewState, onCursor });
  cb.current = { onChange, onSelectionChange, onViewState, onCursor };

  React.useImperativeHandle(ref, () => ({
    get view() {
      return viewRef.current;
    },
    selectionText: () => {
      const v = viewRef.current;
      if (!v) return "";
      return v.state.selection.ranges
        .filter((r) => !r.empty)
        .map((r) => v.state.sliceDoc(r.from, r.to))
        .join(v.state.lineBreak);
    },
  }));

  React.useEffect(() => {
    const reportCursor = (st: EditorState) => {
      const head = st.selection.main.head;
      const line = st.doc.lineAt(head);
      const selection = st.selection.ranges.reduce((a, r) => a + (r.to - r.from), 0);
      cb.current.onCursor?.({ line: line.number, column: head - line.from + 1, selection, eol: st.lineBreak === "\r\n" ? "CRLF" : "LF" });
    };
    const extensions: Extension[] = [
      highlightSpecialChars(),
      drawSelection(),
      dropCursor(),
      rectangularSelection(),
      crosshairCursor(),
      // Raw view shows text, not code: no current-line band or bracket highlighting.
      plain ? [] : highlightActiveLine(),
      highlightSelectionMatches(),
      plain ? [] : bracketMatching(),
      indentOnInput(),
      history(),
      search({ top: true }),
      syntaxHighlighting(classHighlighter),
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap, ...(editable ? [indentWithTab] : [])]),
      C.lines.of(gutter(showLines, plain)),
      C.wrap.of(wrap ? EditorView.lineWrapping : []),
      C.lang.of([]),
      C.sep.of(separatorFor(value)),
      // Always focusable (so Ctrl+A / Ctrl+C / Ctrl+F work in the viewer);
      // read-only is enforced by the readOnly facet, not by contenteditable.
      C.editable.of([EditorView.editable.of(true), EditorState.readOnly.of(!editable)]),
      EditorState.tabSize.of(4),
      EditorView.updateListener.of((u) => {
        const c = viewCallbacks.get(u.view)?.current;
        if (!c) return;
        if (u.docChanged) c.onChange?.(u.state.doc.toString());
        if (u.selectionSet) c.onSelectionChange?.(u.state.selection.ranges.some((r) => !r.empty));
        if (u.selectionSet || u.docChanged) {
          const st = u.state;
          const head = st.selection.main.head;
          const line = st.doc.lineAt(head);
          const selection = st.selection.ranges.reduce((a, r) => a + (r.to - r.from), 0);
          c.onCursor?.({ line: line.number, column: head - line.from + 1, selection, eol: st.lineBreak === "\r\n" ? "CRLF" : "LF" });
        }
      }),
      EditorView.contentAttributes.of({ spellcheck: "false", "aria-label": `${plain ? "Text" : "Code"}: ${filename}` }),
    ];
    const cached = stateKey ? stateCache.get(stateKey) : undefined;
    const reuse = cached && cached.doc.toString() === value;
    const state = reuse ? cached : EditorState.create({ doc: value, extensions });
    const view = new EditorView({ state, parent: host.current! });
    viewCallbacks.set(view, cb as { current: Callbacks });
    viewRef.current = view;
    if (!reuse && initialView && (initialView.anchor !== undefined || initialView.head !== undefined)) {
      const len = view.state.doc.length;
      const anchor = Math.min(initialView.anchor ?? 0, len);
      const head = Math.min(initialView.head ?? anchor, len);
      view.dispatch({ selection: EditorSelection.single(anchor, head) });
    }
    const top = initialView?.scrollTop ?? 0;
    if (top) {
      // Twice: once after layout, once after fonts/gutters settle.
      requestAnimationFrame(() => {
        view.scrollDOM.scrollTop = top;
        requestAnimationFrame(() => (view.scrollDOM.scrollTop = top));
      });
    }
    reportCursor(view.state);
    let raf = 0;
    // Last position seen while attached: the unmount cleanup runs after React has
    // removed the DOM, when scrollTop reads 0 (it would overwrite the saved position).
    let lastTop = top;
    const emitView = (final: boolean) => {
      const sel = view.state.selection.main;
      const scrollTop = view.scrollDOM.isConnected ? view.scrollDOM.scrollTop : lastTop;
      cb.current.onViewState?.({ scrollTop, anchor: sel.anchor, head: sel.head }, final);
    };
    const onScroll = () => {
      if (view.scrollDOM.isConnected) lastTop = view.scrollDOM.scrollTop;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => emitView(false));
    };
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    if (autoFocus) view.focus();
    return () => {
      cancelAnimationFrame(raf);
      view.scrollDOM.removeEventListener("scroll", onScroll);
      emitView(true);
      if (stateKey) cacheState(stateKey, view.state);
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateKey]);

  // External value changes (switching revisions, formatted JSON, reloads).
  React.useEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    const cur = v.state.doc.toString();
    if (cur !== value) {
      v.dispatch({ effects: C.sep.reconfigure(separatorFor(value)) });
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
    }
  }, [value]);

  React.useEffect(() => {
    viewRef.current?.dispatch({ effects: C.wrap.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }, [wrap, stateKey]);
  React.useEffect(() => {
    viewRef.current?.dispatch({ effects: C.lines.reconfigure(gutter(showLines, plain)) });
  }, [showLines, plain, stateKey]);
  React.useEffect(() => {
    viewRef.current?.dispatch({
      effects: C.editable.reconfigure([EditorView.editable.of(true), EditorState.readOnly.of(!editable)]),
    });
  }, [editable, stateKey]);

  React.useEffect(() => {
    let alive = true;
    const v = viewRef.current;
    if (!v) return;
    if (plain) {
      v.dispatch({ effects: C.lang.reconfigure([]) });
      return;
    }
    loadLanguage(filename, language).then((support) => {
      if (alive && viewRef.current) viewRef.current.dispatch({ effects: C.lang.reconfigure(support ?? []) });
    });
    return () => {
      alive = false;
    };
  }, [filename, language, plain, stateKey]);

  // Jump to a search match: select it, scroll it into view, prime Ctrl+F/F3.
  React.useEffect(() => {
    const v = viewRef.current;
    if (!v || !jump) return;
    const lineNo = Math.min(Math.max(1, jump.line), v.state.doc.lines);
    const line = v.state.doc.line(lineNo);
    const from = Math.min(line.from + (jump.column ?? 0), line.to);
    const to = Math.min(from + (jump.length ?? 0), line.to);
    const effects: StateEffect<unknown>[] = [EditorView.scrollIntoView(from, { y: "center" })];
    if (jump.query) effects.push(setSearchQuery.of(new SearchQuery({ search: jump.query, caseSensitive: false })));
    v.dispatch({ selection: EditorSelection.single(from, to), effects });
    v.focus();
    onJumpApplied?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.nonce, stateKey]);

  return <div ref={host} data-editing={editable ? "true" : "false"} className={cn("h-full min-h-0 overflow-hidden", className)} />;
});
