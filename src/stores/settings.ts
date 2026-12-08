import { create } from "zustand";
import { api, toAppError } from "@/lib/ipc";
import { DEFAULT_SHORTCUTS } from "@/lib/shortcuts";
import type { Settings } from "@/lib/types";

export const DEFAULT_SETTINGS: Settings = {
  launchOnStartup: false,
  minimizeToTray: false,
  closeToTray: true,
  backgroundSync: true,
  syncIntervalMinutes: 15,
  cacheContents: true,
  copyMultiFile: "ask",
  copySeparator: "comment",
  quickAccessEnabled: false,
  quickAccessShortcut: "Ctrl+Alt+Space",
  notifications: true,
  githubClientId: null,
  commentTitles: true,
  commentTitleProvider: "builtin",
  ollamaModel: null,
  theme: "system",
  accent: "blue",
  uiFontSize: 14,
  codeFont: "Cascadia Code",
  codeFontSize: 13,
  editorTheme: "auto",
  density: "comfortable",
  defaultView: "cards",
  defaultPage: "overview",
  wordWrap: false,
  lineNumbers: true,
  sidebarCollapsed: false,
  sidebarWidth: 232,
  detailWidth: 560,
  listColumns: ["language", "files", "visibility", "comments", "updated"],
  shortcuts: { ...DEFAULT_SHORTCUTS },
  showPreviews: true,
  previewTabs: true,
  startup: "restore",
  explorerWidth: 272,
  explorerCollapsed: false,
  detailsPanelWidth: 360,
  detailsOpenByDefault: false,
  readingMono: false,
  markdownView: "raw",
  rawWrap: true,
  libraryLayout: "list",
  libraryExcerpts: true,
  showExtensions: false,
  libraryColumns: true,
  readingWidth: "wide",
  readingFont: "sans",
  libraryDocked: true,
  libraryDockedWidth: 320,
  searchPreview: true,
  searchPreviewWidth: 560,
};

interface SettingsStore {
  settings: Settings;
  loaded: boolean;
  load: () => Promise<void>;
  /** Optimistic update; rolls back if the backend rejects (e.g. hotkey in use). */
  update: (patch: Partial<Settings>) => Promise<void>;
  /** Local-only update, persisted later (e.g. while dragging a splitter). */
  setLocal: (patch: Partial<Settings>) => void;
}

/** Maps v1.0 keys to v1.1 ones without deleting the old keys (rollback-safe). */
export function migrateSettings(s: Partial<Settings>): Partial<Settings> {
  const out: Partial<Settings> = { ...s };
  if (out.explorerWidth === undefined && typeof s.sidebarWidth === "number") out.explorerWidth = Math.max(220, s.sidebarWidth);
  if (out.explorerCollapsed === undefined && typeof s.sidebarCollapsed === "boolean") out.explorerCollapsed = s.sidebarCollapsed;
  if (out.detailsPanelWidth === undefined && typeof s.detailWidth === "number") out.detailsPanelWidth = Math.min(560, Math.max(300, s.detailWidth * 0.6));
  if (out.startup === undefined && s.defaultPage) out.startup = "restore";
  return out;
}

/** Sizes for the design B layout (1.2). */
export const SIDEBAR_DEFAULT = 320;
export const SIDEBAR_MIN = 280;
export const SIDEBAR_MAX = 520;
export const PANEL_DEFAULT = 360;
export const PANEL_MIN = 320;
export const PANEL_MAX = 560;

/**
 * One-time 1.2 layout migration (design B). Returns the keys to persist, or
 * null when it already ran. The sidebar is switched on; widths move to the new
 * defaults only when they are still the old 1.1 defaults (or unset), so values
 * the user chose are kept. No key is removed (rollback-safe).
 */
export function layoutMigration(raw: Partial<Settings>): Partial<Settings> | null {
  const from = raw.uiLayout ?? 0;
  if (from >= 3) return null;
  const patch: Partial<Settings> = { uiLayout: 3 };
  if (from < 2) {
    Object.assign(patch, { libraryDocked: true, explorerCollapsed: false });
    if (raw.libraryDockedWidth === undefined || raw.libraryDockedWidth === 340) patch.libraryDockedWidth = SIDEBAR_DEFAULT;
    if (raw.detailsPanelWidth === undefined || raw.detailsPanelWidth === 340) patch.detailsPanelWidth = PANEL_DEFAULT;
  }
  // 1.2.1: Preview defaults to Wide 860 (left-aligned); only the old default moves, a deliberate choice stays.
  if (raw.readingWidth === undefined || raw.readingWidth === "comfortable") patch.readingWidth = "wide";
  return patch;
}

function withDefaults(raw: Partial<Settings>): Settings {
  const s = migrateSettings(raw);
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    shortcuts: { ...DEFAULT_SHORTCUTS, ...(s.shortcuts ?? {}) },
  };
}

export const useSettings = create<SettingsStore>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  load: async () => {
    try {
      const s = await api.getSettings();
      const patch = layoutMigration(s);
      set({ settings: withDefaults(patch ? { ...s, ...patch } : s), loaded: true });
      if (patch) api.updateSettings(patch).catch(() => {});
    } catch {
      set({ loaded: true });
    }
  },
  update: async (patch) => {
    const prev = get().settings;
    set({ settings: { ...prev, ...patch } });
    try {
      const saved = await api.updateSettings(patch);
      set({ settings: withDefaults(saved) });
    } catch (e) {
      set({ settings: prev });
      throw toAppError(e);
    }
  },
  setLocal: (patch) => set({ settings: { ...get().settings, ...patch } }),
}));
