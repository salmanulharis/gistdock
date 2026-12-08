import * as React from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { toast } from "sonner";
import { AlertTriangleIcon, Loader2Icon } from "lucide-react";
import { api, isTauri } from "@/lib/ipc";
import { cn, relativeTime } from "@/lib/utils";
import { useAuth, useBackendEvents, useSyncNow } from "@/hooks/queries";
import { useAppearance } from "@/hooks/useAppearance";
import { toggleExplorer, useGlobalShortcuts } from "@/hooks/useShortcuts";
import { SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN, useSettings } from "@/stores/settings";
import { clamp, maxSidebarWidth, sidebarFits } from "@/lib/layout";
import { askChoice, useUi } from "@/stores/ui";
import { saveWorkspaceNow, startWorkspacePersistence, useWorkspace } from "@/stores/workspace";
import { useDrafts } from "@/stores/drafts";
import { setPublishedHandler } from "@/stores/publish";
import { Splitter } from "@/components/common";
import { CommandPalette } from "@/components/CommandPalette";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { closeQuickLibrary, Explorer } from "@/components/shell/Explorer";
import { TopBar, TabSwitcher } from "@/components/shell/Chrome";
import { Button } from "@/components/ui/button";
import { Overview } from "@/features/Overview";
import { CollectionDialog, CollectionsPage } from "@/features/Collections";
import { ActivityPage } from "@/features/Activity";
import { SettingsPage } from "@/features/Settings";
import { LoginScreen, ReconnectDialog } from "@/features/Login";
import { QuickWindow } from "@/features/QuickWindow";
import { GistTab } from "@/features/GistTab";
import { SearchTab } from "@/features/SearchTab";
import { LibraryTab } from "@/features/Library";
import { GistEditor } from "@/components/workspace/GistEditor";
import type { Tab } from "@/lib/tabs";

const windowLabel = (() => {
  try {
    return isTauri() ? getCurrentWindow().label : "main";
  } catch {
    return "main";
  }
})();

function TabPanel({ tab }: { tab: Tab }) {
  switch (tab.kind) {
    case "gist":
      return <GistTab tab={tab} />;
    case "search":
      return <SearchTab tab={tab} />;
    case "library":
    case "browse":
    case "home":
      return <LibraryTab />;
    case "overview":
      return <Overview />;
    case "settings":
      return <SettingsPage />;
    case "activity":
      return <ActivityPage />;
    case "collections":
      return <CollectionsPage />;
    case "new":
      return tab.draftId ? (
        <GistEditor draftId={tab.draftId} onExit={() => void useWorkspace.getState().close(tab.id)} active />
      ) : null;
  }
}

function ExpiredBanner({ problem }: { problem: string | null }) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b bg-amber-500/10 px-4 py-1.5 text-[12.5px] text-amber-800 dark:text-amber-300">
      <AlertTriangleIcon className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate" title={problem ?? undefined}>
        {problem ?? "Your GitHub authorization expired or was revoked."} Cached gists and your drafts are still available.
      </span>
      <Button size="sm" variant="outline" className="ml-auto h-6" onClick={() => useUi.getState().setReconnectOpen(true)}>
        Reconnect
      </Button>
    </div>
  );
}

function useWindowWidth() {
  const [w, setW] = React.useState(window.innerWidth);
  React.useEffect(() => {
    const h = () => setW(window.innerWidth);
    window.addEventListener("resize", h);
    return () => window.removeEventListener("resize", h);
  }, []);
  return w;
}

function Shell() {
  const tabs = useWorkspace((s) => s.tabs);
  const activeId = useWorkspace((s) => s.activeId);
  const hydrated = useWorkspace((s) => s.hydrated);
  const dockedSetting = useSettings((s) => s.settings.libraryDocked);
  const dockedWidth = useSettings((s) => s.settings.libraryDockedWidth);
  const collapsed = useSettings((s) => s.settings.explorerCollapsed);
  const setLocal = useSettings((s) => s.setLocal);
  const update = useSettings((s) => s.update);
  const overlayOpen = useUi((s) => s.explorerOverlay);
  const { data: auth } = useAuth();
  const width = useWindowWidth();
  const active = tabs.find((t) => t.id === activeId);
  const onLibrary = active?.kind === "library";
  // Design B: the gist sidebar sits beside readers by default. It only steps
  // away when the window is too narrow to keep a 580 px reader (about 900 px);
  // then Ctrl+B shows it over the reader. Details panels never change it.
  const docked = dockedSetting && !collapsed && sidebarFits(width, dockedWidth) && !onLibrary;
  const showOverlay = overlayOpen && !onLibrary && !docked;

  // Close the quick library after a gist opens from it (or the Library tab is shown).
  React.useEffect(() => {
    if (useUi.getState().explorerOverlay) useUi.getState().setExplorerOverlay(false);
  }, [activeId]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      <TopBar libraryPanelOpen={docked || showOverlay} onToggleLibraryPanel={toggleExplorer} />
      {auth?.state === "expired" && <ExpiredBanner problem={auth.problem} />}
      <div className="relative flex min-h-0 flex-1">
        {docked && (
          <>
            <div style={{ width: dockedWidth }} className="shrink-0 bg-sidebar">
              <Explorer variant="docked" />
            </div>
            <Splitter
              label="Resize gist sidebar"
              onDrag={(dx) =>
                setLocal({
                  libraryDockedWidth: clamp(useSettings.getState().settings.libraryDockedWidth + dx, SIDEBAR_MIN, maxSidebarWidth(window.innerWidth, SIDEBAR_MAX, SIDEBAR_MIN)),
                })
              }
              onDragEnd={() => update({ libraryDockedWidth: useSettings.getState().settings.libraryDockedWidth })}
              onReset={() => update({ libraryDockedWidth: SIDEBAR_DEFAULT })}
            />
          </>
        )}
        {showOverlay && (
          <>
            <div className="absolute inset-0 z-30 bg-black/25 dark:bg-black/45" onClick={closeQuickLibrary} aria-hidden />
            <div role="dialog" aria-label="Quick library" aria-modal="false" className="absolute inset-y-0 left-0 z-40 w-[480px] max-w-[92%] border-r shadow-2xl">
              <Explorer variant="overlay" />
            </div>
          </>
        )}
        {/* The reading surface is one raised layer on the base (rounded corner and a hairline beside the sidebar). */}
        <main className={cn("flex min-w-0 flex-1 flex-col overflow-hidden bg-background", docked && "rounded-tl-[10px] shadow-[inset_1px_1px_0_var(--border)]")}>
          <div id="tab-panel" role="tabpanel" aria-labelledby={active ? `tab-${active.id}` : undefined} className="min-h-0 flex-1">
            {!hydrated ? (
              <div className="flex h-full items-center justify-center text-muted-foreground">
                <Loader2Icon className="size-5 animate-spin" />
              </div>
            ) : active ? (
              <TabPanel key={active.id} tab={active} />
            ) : (
              <LibraryTab />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

function MainApp() {
  const loaded = useSettings((s) => s.loaded);
  const { data: auth, isLoading } = useAuth();
  const sync = useSyncNow();
  const syncRef = React.useRef(sync);
  syncRef.current = sync;
  useAppearance();
  useGlobalShortcuts();
  const signedIn = !!auth?.account && auth.state !== "signed_out";

  const onCommand = React.useCallback((cmd: string) => {
    const ws = useWorkspace.getState();
    if (cmd === "new-gist") ws.openNew();
    else if (cmd === "sync") {
      if (!syncRef.current.isPending) syncRef.current.mutate(false); // one request at a time
    }
    else if (cmd.startsWith("open:")) ws.openGist(cmd.slice(5), "permanent");
  }, []);
  useBackendEvents(onCommand);

  React.useEffect(() => {
    useSettings.getState().load();
  }, []);

  // Restore tabs + drafts for the signed-in account; reload them if the account changes.
  const login = auth?.account?.login ?? null;
  React.useEffect(() => {
    if (!loaded || !signedIn || !login) return;
    const ws = useWorkspace.getState();
    if (ws.hydrated && ws.account === login) return;
    void (async () => {
      if (ws.hydrated) await ws.unload(); // flushed under the previous account first
      await useWorkspace.getState().hydrate(login);
    })().then(() => {
        const rec = useDrafts.getState().recovered;
        if (rec) {
          toast.info(`Recovered ${rec.count} unsaved draft${rec.count > 1 ? "s" : ""}`, {
            description: `Last saved locally ${rec.latest ? relativeTime(rec.latest) : "earlier"}. They're open in tabs marked ●.`,
            duration: 8000,
          });
          useDrafts.getState().clearRecovered();
        }
      });
  }, [loaded, signedIn, login]);

  React.useEffect(() => startWorkspacePersistence(), []);

  // After a successful GitHub save, turn draft tabs back into normal gist tabs.
  React.useEffect(() => {
    setPublishedHandler((draftId, detail) => {
      const ws = useWorkspace.getState();
      const tab = ws.tabs.find((t) => t.draftId === draftId);
      if (!tab) return;
      ws.update(tab.id, { kind: "gist", gistId: detail.summary.id, draftId: undefined, editing: false, preview: false });
    });
    return () => setPublishedHandler(null);
  }, []);

  // Flush drafts when the window loses focus / hides, and before quitting.
  React.useEffect(() => {
    const flush = () => {
      void useDrafts.getState().flushAll();
      void saveWorkspaceNow();
    };
    const onVis = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("blur", flush);
    document.addEventListener("visibilitychange", onVis);
    let unlisten: (() => void) | undefined;
    if (isTauri()) {
      listen("app://before-quit", async () => {
        let ok = false;
        try {
          const [flushed] = await Promise.all([useDrafts.getState().flushAll(), saveWorkspaceNow()]);
          ok = flushed;
        } finally {
          api.ackQuit(ok).catch(() => {});
        }
      }).then((u) => (unlisten = u));
      listen("app://quit-blocked", async () => {
        const choice = await askChoice({
          title: "Some changes couldn't be saved locally",
          description:
            "At least one unsaved draft could not be written to this PC (see the tab marked ●). Quitting now would lose those edits. Save them to GitHub or copy them first.",
          choices: [
            { id: "stay", label: "Keep GistDock open" },
            { id: "quit", label: "Quit and lose them", variant: "destructive" },
          ],
        });
        if (choice === "quit") api.forceQuit().catch(() => {});
      }).then((u) => {
        const prev = unlisten;
        unlisten = () => {
          prev?.();
          u();
        };
      });
    }
    return () => {
      window.removeEventListener("blur", flush);
      document.removeEventListener("visibilitychange", onVis);
      unlisten?.();
    };
  }, []);

  React.useEffect(() => {
    if (loaded && !isLoading && isTauri()) api.appReady().catch(() => {});
  }, [loaded, isLoading]);

  React.useEffect(() => {
    const h = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest("input, textarea, .cm-editor, .selectable")) e.preventDefault();
    };
    window.addEventListener("contextmenu", h);
    return () => window.removeEventListener("contextmenu", h);
  }, []);

  if (!loaded || isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <Loader2Icon className="size-5 animate-spin" />
      </div>
    );
  }

  return (
    <>
      <div className={cn("h-full", !signedIn && "hidden")}>{signedIn && <Shell />}</div>
      {!signedIn && <LoginScreen />}
      <CommandPalette />
      <TabSwitcher />
      <CollectionDialog />
      <ConfirmDialog />
      <ReconnectDialog />
    </>
  );
}

export default function App() {
  if (windowLabel === "quick") return <QuickWindow />;
  return <MainApp />;
}
