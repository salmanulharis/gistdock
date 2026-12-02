import { useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, isTauri } from "@/lib/ipc";
import { allowedInEditable, eventToShortcut, resolveShortcuts, type ShortcutAction } from "@/lib/shortcuts";
import { isEditableTarget } from "@/lib/utils";
import type { GistSummary } from "@/lib/types";
import { useSettings } from "@/stores/settings";
import { sidebarFits } from "@/lib/layout";
import { useUi } from "@/stores/ui";
import { activeTab, useWorkspace } from "@/stores/workspace";
import { useExplorer } from "@/stores/explorer";
import { editActiveGist } from "@/features/GistTab";
import { closeQuickLibrary } from "@/components/shell/Explorer";
import { queryClient, qk, useSyncNow } from "./queries";
import { useCopy } from "./useCopy";

/** The gist sidebar can sit beside the reader (setting on and the window wide enough). */
const dockedVisible = () => {
  const s = useSettings.getState().settings;
  return s.libraryDocked && sidebarFits(window.innerWidth, s.libraryDockedWidth);
};

/** Shows the Library: the tab itself (v1.3; Home and Browse moved here). */
export function revealExplorer() {
  useUi.getState().setExplorerOverlay(false);
  useWorkspace.getState().openLibrary();
}

/**
 * Ctrl+B: the quick library over the reader — the reader stays loaded
 * underneath, so its tab, scroll position and selection are kept. With
 * "Keep library docked" on, it shows or hides the docked list instead.
 */
export function toggleExplorer() {
  if (activeTab()?.kind === "library") {
    document.getElementById("library-list")?.focus();
    return;
  }
  if (dockedVisible()) {
    void useSettings.getState().update({ explorerCollapsed: !useSettings.getState().settings.explorerCollapsed });
    return;
  }
  const ui = useUi.getState();
  if (ui.explorerOverlay) closeQuickLibrary();
  else {
    useExplorer.getState().focusFilter("panel");
    ui.setExplorerOverlay(true);
  }
}

function gistById(id: string | undefined | null): GistSummary | undefined {
  return id ? queryClient.getQueryData<GistSummary[]>(qk.gists)?.find((g) => g.id === id) : undefined;
}

/** The gist keyboard actions target: focused explorer row, else the active tab's gist. */
function targetGist(): GistSummary | undefined {
  const inExplorer = !!document.activeElement?.closest?.("[aria-label='Gist explorer'], [data-library]");
  if (inExplorer) {
    const g = gistById(useExplorer.getState().cursorId);
    if (g) return g;
  }
  const t = activeTab();
  return t?.kind === "gist" ? gistById(t.gistId) : undefined;
}

/**
 * The single app-wide keyboard dispatcher. All v1.0 shortcuts keep their
 * meaning; editor-reserved keys are never taken while typing.
 */
export function useGlobalShortcuts() {
  const shortcuts = useSettings((s) => s.settings.shortcuts);
  const sync = useSyncNow();
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const { copy } = useCopy();

  useEffect(() => {
    const map = resolveShortcuts(shortcuts);
    const byKey = new Map<string, ShortcutAction>();
    for (const [action, sc] of Object.entries(map)) byKey.set(sc, action as ShortcutAction);

    const onKey = (e: KeyboardEvent) => {
      const sc = eventToShortcut(e);
      if (!sc) return;
      // Never let the webview reload, print or open source views.
      if (["F5", "Ctrl+R", "Ctrl+F5", "Ctrl+Shift+R", "Ctrl+P", "Ctrl+U", "Ctrl+J", "Ctrl+S"].includes(sc)) e.preventDefault();

      // A focused component (e.g. CodeMirror, the editor's Ctrl+S) already handled it.
      if (e.defaultPrevented && !["F5", "Ctrl+R", "Ctrl+F5", "Ctrl+Shift+R", "Ctrl+P", "Ctrl+U", "Ctrl+J", "Ctrl+S"].includes(sc)) return;
      if (e.defaultPrevented && sc === "Ctrl+S") return;
      const ws = useWorkspace.getState();
      const ui = useUi.getState();
      // The quick library is a non-modal panel, not a dialog that blocks shortcuts.
      const dialogOpen = !!document.querySelector("[role=dialog]:not([aria-label='Quick library']),[role=alertdialog]");
      const target = e.target as HTMLElement | null;
      const editingCode = !!target?.closest?.('[data-editing="true"] .cm-editor');

      if (sc === "F11" && isTauri()) {
        e.preventDefault();
        const w = getCurrentWindow();
        w.isFullscreen().then((fs) => w.setFullscreen(!fs)).catch(() => {});
        return;
      }
      if (sc === "Escape") {
        if (ui.explorerOverlay && !document.querySelector("[role=menu],[role=alertdialog],[role=dialog][aria-modal=true]")) closeQuickLibrary();
        return;
      }

      // Fixed, Chrome-compatible tab keys.
      if (!dialogOpen && /^Ctrl\+(Shift\+)?Page(Up|Down)$/.test(sc)) {
        e.preventDefault();
        const dir = sc.endsWith("Down") ? 1 : -1;
        if (sc.includes("Shift")) {
          const i = ws.tabs.findIndex((t) => t.id === ws.activeId);
          if (i >= 0 && ws.activeId) ws.move(ws.activeId, i + dir);
        } else ws.cycle(dir);
        return;
      }
      if (!dialogOpen && /^Ctrl\+[1-9]$/.test(sc)) {
        e.preventDefault();
        const n = Number(sc.slice(5));
        ws.activateIndex(n === 9 ? -1 : n - 1);
        return;
      }

      const action = byKey.get(sc);
      if (!action) return;
      if (isEditableTarget(target) && !allowedInEditable(sc)) return;
      if (editingCode && (action === "goBack" || action === "goForward")) return; // the editor uses Alt+Arrows
      if (dialogOpen && action !== "palette" && action !== "tabSwitcher") return;
      e.preventDefault();

      switch (action) {
        case "palette":
          ui.setTabSwitcherOpen(false);
          ui.setPaletteOpen(!ui.paletteOpen);
          break;
        case "tabSwitcher":
          ui.setPaletteOpen(false);
          ui.setTabSwitcherOpen(!ui.tabSwitcherOpen);
          break;
        case "newGist":
          ws.openNew();
          break;
        case "search": {
          // On the Library: its search field. Elsewhere: the quick library's (or the docked list's).
          const onLibrary = activeTab()?.kind === "library";
          useExplorer.getState().focusFilter(onLibrary ? "library" : "panel");
          if (!onLibrary && !dockedVisible()) ui.setExplorerOverlay(true);
          else if (!onLibrary && useSettings.getState().settings.explorerCollapsed) void useSettings.getState().update({ explorerCollapsed: false });
          break;
        }
        case "fullSearch":
          ws.openSearch();
          break;
        case "refresh":
          if (!syncRef.current.isPending) syncRef.current.mutate(false);
          break;
        case "copyCurrent": {
          const g = targetGist();
          if (g) void copy(g.id, "auto", null, { toast: true });
          break;
        }
        case "toggleSidebar":
          toggleExplorer();
          break;
        case "editCurrent":
          void editActiveGist();
          break;
        case "favoriteCurrent": {
          const g = targetGist();
          if (g) {
            api.setFavorite(g.id, !g.favorite).catch(() => {});
            queryClient.setQueryData<GistSummary[]>(qk.gists, (old) => old?.map((x) => (x.id === g.id ? { ...x, favorite: !x.favorite } : x)));
          }
          break;
        }
        case "toggleView":
          ui.setExplorerOverlay(false);
          ws.openLibrary();
          break;
        case "openSettings":
          ws.openSingleton("settings");
          break;
        case "closeTab":
          if (ws.activeId) void ws.close(ws.activeId);
          break;
        case "nextTab":
          ws.cycle(1);
          break;
        case "prevTab":
          ws.cycle(-1);
          break;
        case "reopenTab":
          ws.reopen();
          break;
        case "goBack":
          ws.back();
          break;
        case "goForward":
          ws.forward();
          break;
        case "toggleDetails": {
          const t = activeTab();
          if (t?.kind === "gist") ws.update(t.id, { detailsOpen: !(t.detailsOpen ?? useSettings.getState().settings.detailsOpenByDefault) });
          break;
        }
      }
    };

    // Mouse back/forward buttons.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) e.preventDefault();
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) useWorkspace.getState().back();
      if (e.button === 4) useWorkspace.getState().forward();
    };
    // In the read-only viewer CodeMirror would consume Alt+Arrows (syntax cursor
    // moves) before the bubble-phase dispatcher sees them, so Back/Forward did
    // nothing right after jumping to a search match. Outside edit mode they win;
    // while editing, the editor keeps them (see `editingCode` above).
    const onKeyCapture = (e: KeyboardEvent) => {
      const sc = eventToShortcut(e);
      const action = sc ? byKey.get(sc) : undefined;
      if (action !== "goBack" && action !== "goForward") return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest?.(".cm-editor") || target.closest('[data-editing="true"]')) return;
      if (document.querySelector("[role=dialog],[role=alertdialog]")) return;
      e.preventDefault();
      e.stopPropagation();
      const ws = useWorkspace.getState();
      if (action === "goBack") ws.back();
      else ws.forward();
    };
    window.addEventListener("keydown", onKeyCapture, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("keydown", onKeyCapture, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [shortcuts, copy]);
}
