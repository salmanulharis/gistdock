// Top bar (explorer controls, tabs, search, account), sync footer and tab switcher.
import * as React from "react";
import { Command } from "cmdk";
import { Dialog as D } from "radix-ui";
import {
  ActivityIcon,
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloudOffIcon,
  FilePlus2Icon,
  FolderKanbanIcon,
  LayoutDashboardIcon,
  LibraryBigIcon,
  Loader2Icon,
  LogInIcon,
  LogOutIcon,
  PanelLeftIcon,
  RefreshCwIcon,
  SearchIcon,
  SettingsIcon,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/ipc";
import { canGoBack, canGoForward } from "@/lib/tabs";
import { cn, relativeTime } from "@/lib/utils";
import { qk, queryClient, reportError, useAuth, useGistMap, useSync, useSyncNow } from "@/hooks/queries";
import { useSettings } from "@/stores/settings";
import { useStatus } from "@/stores/status";
import { useUi, confirmAction } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { useDrafts } from "@/stores/drafts";
import { Avatar } from "../common";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  MenuShortcut,
} from "../ui/menu";
import { Kbd, Tooltip } from "../ui/misc";
import { TabIcon, TabStrip, tabTitle } from "./TabStrip";

export function useIndexStats() {
  return useQuery({ queryKey: ["indexStats"], queryFn: api.indexStats, staleTime: 15_000 });
}

export async function signOutFlow() {
  let drafts = 0;
  try {
    drafts = (await api.draftCounts()).mine;
  } catch {
    /* ignore */
  }
  const ok = await confirmAction({
    title: "Sign out of GitHub?",
    description:
      "Your access token will be removed from Windows Credential Manager. Settings, collections, tags and cached gists stay on this PC." +
      (drafts ? ` You have ${drafts} unsaved draft${drafts > 1 ? "s" : ""}; ${drafts > 1 ? "they" : "it"} will be kept for when you sign in again.` : ""),
    confirmLabel: "Sign out",
  });
  if (!ok) return;
  try {
    await useWorkspace.getState().unload();
    await api.authLogout();
    queryClient.invalidateQueries({ queryKey: qk.auth });
  } catch (e) {
    reportError(e);
  }
}

/** Width the tab row needs before the search field collapses to an icon. */
const TAB_MIN = 132;
const PIN_W = 150;
const LIBRARY_TAB_W = 44;
const SEARCH_FULL = 270;
const LEFT_W = 104;
/** Extra room the active tab may take (it widens to 320 px to show its title). */
const ACTIVE_EXTRA = 320 - TAB_MIN;

/**
 * The single top row (v1.3): quick-library toggle and history, Chrome-style
 * tabs led by the pinned Library tab, a search field that collapses to an
 * icon when the tabs get crowded (Ctrl+K always works), and the account menu.
 */
export function TopBar({ libraryPanelOpen, onToggleLibraryPanel }: { libraryPanelOpen: boolean; onToggleLibraryPanel: () => void }) {
  const { data: auth } = useAuth();
  const back = useWorkspace((s) => canGoBack(s));
  const fwd = useWorkspace((s) => canGoForward(s));
  const tabs = useWorkspace((s) => s.tabs);
  const shortcuts = useSettings((s) => s.settings.shortcuts);
  const ws = useWorkspace.getState();
  const rowRef = React.useRef<HTMLDivElement>(null);
  const [rowW, setRowW] = React.useState(1200);
  React.useLayoutEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRowW(el.clientWidth));
    ro.observe(el);
    setRowW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const leftW = LEFT_W;
  const onLibrary = useWorkspace((s) => s.tabs.find((t) => t.id === s.activeId)?.kind === "library");
  const pinned = tabs.filter((t) => t.pinned && t.kind !== "library").length;
  const activeWide = useWorkspace((s) => {
    const t = s.tabs.find((x) => x.id === s.activeId);
    return !!t && t.kind !== "library" && !t.pinned;
  });
  const needed = LIBRARY_TAB_W + pinned * PIN_W + (tabs.length - pinned - 1) * TAB_MIN + (activeWide ? ACTIVE_EXTRA : 0) + 84;
  const crowded = rowW - leftW - SEARCH_FULL - 56 < needed;
  const paletteKey = shortcuts.palette ?? "Ctrl+K";
  const openSearch = () => useUi.getState().setPaletteOpen(true);

  return (
    <div ref={rowRef} className="flex h-[40px] shrink-0 items-end bg-sidebar">
      <div className="flex h-full shrink-0 items-center gap-0.5 pr-1.5 pl-2" style={{ width: leftW }}>
        <Tooltip content={onLibrary ? "Gist sidebar (from a reader)" : libraryPanelOpen ? "Hide the gist sidebar" : "Show the gist sidebar"} shortcut={shortcuts.toggleSidebar}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Library panel"
            aria-pressed={libraryPanelOpen}
            disabled={onLibrary}
            onClick={onToggleLibraryPanel}
            className={cn("text-muted-foreground", libraryPanelOpen && "bg-accent text-foreground")}
          >
            <PanelLeftIcon />
          </Button>
        </Tooltip>
        <Tooltip content="Back" shortcut={shortcuts.goBack}>
          <Button variant="ghost" size="icon-sm" aria-label="Back" disabled={!back} onClick={() => ws.back()} className="text-muted-foreground">
            <ChevronLeftIcon />
          </Button>
        </Tooltip>
        <Tooltip content="Forward" shortcut={shortcuts.goForward}>
          <Button variant="ghost" size="icon-sm" aria-label="Forward" disabled={!fwd} onClick={() => ws.forward()} className="text-muted-foreground">
            <ChevronRightIcon />
          </Button>
        </Tooltip>
      </div>
      <TabStrip crowded={crowded} />
      {crowded ? (
        <Tooltip content="Search gists" shortcut={paletteKey}>
          <button
            onClick={openSearch}
            aria-label={`Search gists (${paletteKey})`}
            aria-keyshortcuts={paletteKey.replace("Ctrl", "Control")}
            className="mx-1.5 mb-[5px] flex size-[30px] shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SearchIcon className="size-4" />
          </button>
        </Tooltip>
      ) : (
        <button
          onClick={openSearch}
          aria-keyshortcuts={paletteKey.replace("Ctrl", "Control")}
          className="mx-2 mb-[5px] flex h-[30px] shrink-0 items-center gap-2 rounded-md px-2.5 text-left text-[12.5px] text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)] outline-none hover:bg-row-hover hover:shadow-[inset_0_0_0_1px_var(--input)] focus-visible:ring-2 focus-visible:ring-ring"
          style={{ width: SEARCH_FULL }}
        >
          <SearchIcon className="size-[15px] shrink-0" />
          <span className="truncate">Search or jump to a gist</span>
          <span className="ml-auto" aria-hidden>
            <Kbd keys={paletteKey} className="h-4 border-0 bg-transparent px-0.5 shadow-[inset_0_0_0_1px_var(--border)]" />
          </span>
        </button>
      )}
      <AccountMenu login={auth?.account?.login} name={auth?.account?.name} avatarUrl={auth?.account?.avatarUrl} expired={auth?.state === "expired"} />
    </div>
  );
}

function AccountMenu({ login, name, avatarUrl, expired }: { login?: string; name?: string | null; avatarUrl?: string | null; expired: boolean }) {
  const shortcuts = useSettings((s) => s.settings.shortcuts);
  const sync = useSyncNow();
  const { data } = useSync();
  const ws = useWorkspace.getState();
  const last = data?.status.lastSyncedAt;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="mr-3 mb-2 ml-0.5 shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Account menu">
          <Avatar src={avatarUrl} login={login} size={24} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="tracking-normal normal-case">
          <div className="text-[13px] font-semibold text-foreground">{name || login}</div>
          <div className="text-[12px] font-normal">@{login}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => ws.openLibrary()}>
          <LibraryBigIcon /> Library <MenuShortcut>{shortcuts.toggleView}</MenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => ws.openNew()}>
          <FilePlus2Icon /> New gist <MenuShortcut>{shortcuts.newGist}</MenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => ws.openSingleton("overview")}>
          <LayoutDashboardIcon /> Overview
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => ws.openSingleton("collections")}>
          <FolderKanbanIcon /> Collections
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => ws.openSingleton("activity")}>
          <ActivityIcon /> Activity
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => ws.openSearch(undefined, { newTab: true })}>
          <SearchIcon /> New search tab <MenuShortcut>{shortcuts.fullSearch}</MenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => ws.openSingleton("settings")}>
          <SettingsIcon /> Settings <MenuShortcut>{shortcuts.openSettings}</MenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={sync.isPending} onSelect={() => sync.mutate(false)}>
          <RefreshCwIcon /> Sync now
          <MenuShortcut>{last ? relativeTime(last) : ""}</MenuShortcut>
        </DropdownMenuItem>
        {expired && (
          <DropdownMenuItem onSelect={() => useUi.getState().setReconnectOpen(true)}>
            <LogInIcon /> Reconnect to GitHub
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => void signOutFlow()}>
          <LogOutIcon /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Explorer footer: sync state (click to sync, Shift+click for a full sync),
 * with API quota and search-index coverage in the tooltip.
 */
export function SyncFooter() {
  const { data } = useSync();
  const sync = useSyncNow();
  const { data: index } = useIndexStats();
  const s = data?.status;
  const rl = data?.rateLimit;
  const state = s?.state ?? "idle";
  const syncing = state === "syncing" || sync.isPending;
  const failed = state === "error" || state === "rate_limited" || state === "auth";
  const incomplete = !!index && (index.pending > 0 || index.unindexableFiles > 0);
  const icon = syncing ? (
    <Loader2Icon className="size-3.5 animate-spin" />
  ) : state === "offline" ? (
    <CloudOffIcon className="size-3.5 text-warning" />
  ) : failed ? (
    <AlertCircleIcon className="size-3.5 text-destructive" />
  ) : (
    <CheckIcon className="size-3.5" />
  );
  const label = syncing
    ? s?.total
      ? `${s.phase ?? "Syncing"} ${s.done}/${s.total}`
      : (s?.phase ?? "Syncing…")
    : state === "offline"
      ? "Offline — showing cache"
      : state === "rate_limited"
        ? "Rate limited"
        : failed
          ? "Sync failed"
          : s?.lastSyncedAt
            ? `Synced ${relativeTime(s.lastSyncedAt)}`
            : "Not synced yet";
  return (
    <div className="flex h-8 shrink-0 items-center gap-1 text-[12px] text-muted-foreground" role="status">
      <Tooltip
        side="top"
        content={
          <div className="max-w-80 space-y-0.5">
            <div>{label}</div>
            {s?.lastError && !syncing && <div className="opacity-80">{s.lastError}</div>}
            {rl && rl.remaining >= 0 && (
              <div className="opacity-80">
                GitHub API: {rl.remaining.toLocaleString()} of {rl.limit.toLocaleString()} requests left this hour
              </div>
            )}
            {index && (
              <div className="opacity-80">
                Search index: contents of {index.indexed.toLocaleString()} of {index.gists.toLocaleString()} gists
                {index.pending ? ` (${index.pending} pending)` : ""}
                {index.unindexableFiles ? `; ${index.unindexableFiles} file(s) can't be indexed` : ""}
              </div>
            )}
            <div className="opacity-70">Click to sync · Shift+click for a full sync</div>
          </div>
        }
      >
        <button
          onClick={(e) => !syncing && sync.mutate(e.shiftKey)}
          className="flex h-6 min-w-0 items-center gap-1.5 rounded px-1.5 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {icon}
          <span className="truncate">{label}</span>
        </button>
      </Tooltip>
      {incomplete && (
        <Tooltip content="Search index incomplete — open Search for details">
          <button
            onClick={() => useWorkspace.getState().openSearch()}
            aria-label="Search index incomplete"
            className="ml-auto flex size-6 items-center justify-center rounded text-warning outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <AlertTriangleIcon className="size-3.5" />
          </button>
        </Tooltip>
      )}
    </div>
  );
}

/** Line/column readout for the active code view or editor (was in the status bar). */
export function EditorStatusText({ className }: { className?: string }) {
  const editor = useStatus((s) => s.editor);
  if (!editor) return null;
  return (
    <span aria-label="Editor status" className={cn("inline-flex shrink-0 items-center gap-2 text-[12px] whitespace-nowrap text-muted-foreground tabular-nums", className)}>
      <span>
        Ln {editor.line}, Col {editor.column}
        {editor.selection > 0 && ` (${editor.selection} selected)`}
      </span>
      {editor.eol && <span title="Line endings are preserved exactly when copying and saving">{editor.eol}</span>}
    </span>
  );
}

/** Ctrl+Shift+A: searchable list of open tabs. */
export function TabSwitcher() {
  const open = useUi((s) => s.tabSwitcherOpen);
  const setOpen = useUi((s) => s.setTabSwitcherOpen);
  const tabs = useWorkspace((s) => s.tabs);
  const activeId = useWorkspace((s) => s.activeId);
  const drafts = useDrafts((s) => s.drafts);
  const gistMap = useGistMap();
  const [q, setQ] = React.useState("");
  React.useEffect(() => {
    if (!open) setQ("");
  }, [open]);
  const items = tabs
    .map((t) => {
      const g = t.gistId ? gistMap.get(t.gistId) : undefined;
      const title = tabTitle(t, g, t.draftId ? drafts[t.draftId]?.description : undefined);
      const files = g?.files.map((f) => f.filename).join(" ") ?? "";
      return { t, g, title, hay: `${title} ${files}`.toLowerCase() };
    })
    .filter((x) => !q || q.toLowerCase().split(/\s+/).every((w) => x.hay.includes(w)));
  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/25" />
        <D.Content aria-describedby={undefined} className="fixed top-[14vh] left-1/2 z-50 w-[min(560px,calc(100%-2rem))] -translate-x-1/2 overflow-hidden rounded-lg border bg-popover shadow-xl">
          <D.Title className="sr-only">Search open tabs</D.Title>
          <Command loop shouldFilter={false}>
            <div className="flex items-center gap-2 border-b px-3">
              <SearchIcon className="size-4 text-muted-foreground" />
              <Command.Input value={q} onValueChange={setQ} placeholder="Search open tabs…" className="h-11 flex-1 bg-transparent text-[14px] outline-none" />
            </div>
            <Command.List className="max-h-[50vh] overflow-y-auto p-1.5">
              <Command.Empty className="py-6 text-center text-[13px] text-muted-foreground">No matching tabs.</Command.Empty>
              {items.map(({ t, g, title }) => (
                <Command.Item
                  key={t.id}
                  value={t.id}
                  onSelect={() => {
                    useWorkspace.getState().activate(t.id);
                    setOpen(false);
                  }}
                  className="flex cursor-default items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] aria-selected:bg-accent"
                >
                  <TabIcon tab={t} gist={g} />
                  <span className={cn("min-w-0 flex-1 truncate", t.preview && "italic")}>{title}</span>
                  {t.id === activeId && <span className="text-[12px] text-muted-foreground">current</span>}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
