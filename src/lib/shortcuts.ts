// Keyboard shortcut definitions, normalization and matching.

export type ShortcutAction =
  | "palette"
  | "newGist"
  | "search"
  | "refresh"
  | "copyCurrent"
  | "toggleSidebar"
  | "editCurrent"
  | "favoriteCurrent"
  | "toggleView"
  | "openSettings"
  | "closeTab"
  | "nextTab"
  | "prevTab"
  | "reopenTab"
  | "tabSwitcher"
  | "fullSearch"
  | "goBack"
  | "goForward"
  | "toggleDetails";

export const DEFAULT_SHORTCUTS: Record<ShortcutAction, string> = {
  palette: "Ctrl+K",
  newGist: "Ctrl+N",
  search: "Ctrl+F",
  refresh: "Ctrl+R",
  copyCurrent: "Ctrl+Shift+C",
  toggleSidebar: "Ctrl+B",
  editCurrent: "Ctrl+E",
  favoriteCurrent: "Ctrl+D",
  toggleView: "Ctrl+Shift+L",
  openSettings: "Ctrl+,",
  closeTab: "Ctrl+W",
  nextTab: "Ctrl+Tab",
  prevTab: "Ctrl+Shift+Tab",
  reopenTab: "Ctrl+Shift+T",
  tabSwitcher: "Ctrl+Shift+A",
  fullSearch: "Ctrl+Shift+F",
  goBack: "Alt+ArrowLeft",
  goForward: "Alt+ArrowRight",
  toggleDetails: "Ctrl+Alt+B",
};

/** Non-customizable keys handled by the dispatcher (documented in Settings). */
export const FIXED_SHORTCUTS: { keys: string; label: string }[] = [
  { keys: "Ctrl+S", label: "Save to GitHub (while editing)" },
  { keys: "Ctrl+PageDown", label: "Next tab" },
  { keys: "Ctrl+PageUp", label: "Previous tab" },
  { keys: "Ctrl+1", label: "Go to the Library; Ctrl+2 … Ctrl+8 go to tabs 2–8" },
  { keys: "Ctrl+9", label: "Go to last tab" },
  { keys: "Ctrl+Shift+PageDown", label: "Move tab right" },
  { keys: "Ctrl+Shift+PageUp", label: "Move tab left" },
  { keys: "F11", label: "Full screen" },
  { keys: "Escape", label: "Close dialogs, menus and the quick library (back to reading)" },
];

/** Keys used inside gist lists (explorer, search results, palette). Unchanged from v1.0. */
export const LIST_KEYS: { keys: string; label: string }[] = [
  { keys: "Enter", label: "Open (preview tab)" },
  { keys: "Ctrl+Enter", label: "Copy" },
  { keys: "Shift+Enter", label: "Copy as Markdown" },
  { keys: "Alt+Enter", label: "Open in a new tab" },
];

export const SHORTCUT_LABELS: Record<ShortcutAction, string> = {
  palette: "Open command palette",
  newGist: "New gist",
  search: "Search the Library (Library tab) or the quick library",
  refresh: "Sync with GitHub",
  copyCurrent: "Copy selected gist",
  toggleSidebar: "Quick library (over the reader)",
  editCurrent: "Edit selected gist",
  favoriteCurrent: "Toggle bookmark (Favorites)",
  toggleView: "Open the Library",
  openSettings: "Open settings",
  closeTab: "Close tab",
  nextTab: "Next tab",
  prevTab: "Previous tab",
  reopenTab: "Reopen closed tab",
  tabSwitcher: "Search open tabs",
  fullSearch: "New search tab",
  goBack: "Go back",
  goForward: "Go forward",
  toggleDetails: "Toggle details panel",
};

const MODS = ["Ctrl", "Alt", "Shift", "Meta"] as const;

const KEY_ALIASES: Record<string, string> = {
  " ": "Space",
  Spacebar: "Space",
  Esc: "Escape",
  Del: "Delete",
  Up: "ArrowUp",
  Down: "ArrowDown",
  Left: "ArrowLeft",
  Right: "ArrowRight",
};

function normalizeKey(k: string): string {
  const a = KEY_ALIASES[k] ?? k;
  return a.length === 1 ? a.toUpperCase() : a.charAt(0).toUpperCase() + a.slice(1);
}

/** Canonical form: modifiers in fixed order, key last. "shift+ctrl+k" → "Ctrl+Shift+K". */
export function normalizeShortcut(s: string): string {
  const parts = s
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  // Support "Ctrl++" (plus key).
  if (s.trim().endsWith("++")) parts.push("+");
  const mods = new Set<string>();
  let key = "";
  for (const p of parts) {
    const lower = p.toLowerCase();
    if (lower === "ctrl" || lower === "control" || lower === "cmdorctrl" || lower === "commandorcontrol") mods.add("Ctrl");
    else if (lower === "alt" || lower === "option") mods.add("Alt");
    else if (lower === "shift") mods.add("Shift");
    else if (lower === "meta" || lower === "win" || lower === "super" || lower === "cmd") mods.add("Meta");
    else key = normalizeKey(p);
  }
  return [...MODS.filter((m) => mods.has(m)), key].filter(Boolean).join("+");
}

/** Converts a keyboard event into canonical shortcut text, or null for bare modifiers. */
export function eventToShortcut(e: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">): string | null {
  if (["Control", "Shift", "Alt", "Meta", "OS"].includes(e.key)) return null;
  let key: string;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (e.code === "Space") key = "Space";
  else key = normalizeKey(e.key);
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Meta"].filter(Boolean);
  return [...mods, key].join("+");
}

export function resolveShortcuts(custom: Record<string, string> | undefined): Record<ShortcutAction, string> {
  const out = { ...DEFAULT_SHORTCUTS };
  if (custom) {
    for (const k of Object.keys(out) as ShortcutAction[]) {
      if (custom[k]) out[k] = normalizeShortcut(custom[k]);
    }
  }
  return out;
}

/** Shortcuts that editors and text inputs rely on and that we must never override. */
export const RESERVED_IN_EDITORS = new Set([
  "Ctrl+C",
  "Ctrl+V",
  "Ctrl+X",
  "Ctrl+A",
  "Ctrl+Z",
  "Ctrl+Y",
  "Ctrl+Shift+Z",
  "Ctrl+F",
  "Ctrl+G",
  "Ctrl+H",
  "Ctrl+D",
  "Ctrl+/",
  "Ctrl+[",
  "Ctrl+]",
  "Ctrl+Home",
  "Ctrl+End",
  "Ctrl+ArrowLeft",
  "Ctrl+ArrowRight",
  "Ctrl+Backspace",
  "Ctrl+Delete",
  "Ctrl+Shift+L", // CodeMirror: select all matches
  "Ctrl+Shift+K", // CodeMirror: delete line
]);

/** Whether a global shortcut may fire while focus is in a text field/editor. */
export function allowedInEditable(shortcut: string): boolean {
  const hasMod = shortcut.startsWith("Ctrl+") || shortcut.startsWith("Alt+") || shortcut.startsWith("Meta+");
  return hasMod && !RESERVED_IN_EDITORS.has(shortcut);
}

export function findConflicts(map: Record<string, string>): string[] {
  const seen = new Map<string, string>();
  const dup: string[] = [];
  for (const [action, sc] of Object.entries(map)) {
    const n = normalizeShortcut(sc);
    if (seen.has(n)) dup.push(n);
    else seen.set(n, action);
  }
  return dup;
}

/** Display form, e.g. "Ctrl+Shift+C" → ["Ctrl", "Shift", "C"]. */
export function shortcutKeys(s: string): string[] {
  const n = normalizeShortcut(s);
  if (n.endsWith("++")) return [...n.slice(0, -2).split("+"), "+"];
  return n.split("+").map((k) => (k === "ArrowUp" ? "↑" : k === "ArrowDown" ? "↓" : k));
}
