import * as React from "react";
import {
  ActivityIcon,
  ChevronDownIcon,
  FilePlus2Icon,
  FolderKanbanIcon,
  HomeIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  LibraryBigIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  SettingsIcon,
  XIcon,
  ExternalLinkIcon,
  FileCodeIcon,
  FileTextIcon,
  LocateFixedIcon,
} from "lucide-react";
import { displayTitle, primaryLanguage } from "@/lib/gist";
import type { Tab } from "@/lib/tabs";
import type { GistSummary } from "@/lib/types";
import { api } from "@/lib/ipc";
import { cn } from "@/lib/utils";
import { reportError, useGistMap } from "@/hooks/queries";
import { useDrafts } from "@/stores/drafts";
import { tabIsDirty, useWorkspace } from "@/stores/workspace";
import { useExplorer } from "@/stores/explorer";
import { useSettings } from "@/stores/settings";
import { isDraftDirty } from "@/lib/draft";
import { isTextLanguage } from "@/lib/languages";
import { Button } from "../ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  MenuShortcut,
} from "../ui/menu";
import { Tooltip } from "../ui/misc";

const KIND_META: Record<Exclude<Tab["kind"], "gist">, { label: string; icon: React.ElementType }> = {
  library: { label: "Library", icon: LibraryBigIcon },
  overview: { label: "Overview", icon: LayoutDashboardIcon },
  home: { label: "Library", icon: HomeIcon },
  search: { label: "Search", icon: SearchIcon },
  browse: { label: "Library", icon: LayoutGridIcon },
  settings: { label: "Settings", icon: SettingsIcon },
  activity: { label: "Activity", icon: ActivityIcon },
  collections: { label: "Collections", icon: FolderKanbanIcon },
  new: { label: "New gist", icon: FilePlus2Icon },
};

export function tabTitle(tab: Tab, gist: GistSummary | undefined, draftDesc?: string, showExt = useSettings.getState().settings.showExtensions): string {
  if (tab.kind === "gist") return gist ? displayTitle(gist, showExt) : "Unavailable gist";
  if (tab.kind === "search") return tab.search?.query ? `Search: ${tab.search.query}` : "Search";
  if (tab.kind === "new") return draftDesc?.trim() || "New gist";
  return KIND_META[tab.kind].label;
}

/** Tabs show a quiet file icon; the language is in the tab's tooltip (design B). */
export function TabIcon({ tab, gist, className }: { tab: Tab; gist?: GistSummary; className?: string }) {
  if (tab.kind === "gist") {
    const lang = gist ? primaryLanguage(gist) : null;
    const Icon = !lang || isTextLanguage(lang) ? FileTextIcon : FileCodeIcon;
    return <Icon aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground", className)} />;
  }
  const Icon = KIND_META[tab.kind].icon;
  return <Icon className={cn("size-3.5 shrink-0 text-muted-foreground", tab.kind === "library" && "size-[15px]", className)} />;
}

/** The Library tab's menu: it is always open and first, so only bulk actions apply. */
function LibraryMenuItems({ tab }: { tab: Tab }) {
  const ws = useWorkspace.getState();
  return (
    <>
      <ContextMenuItem onSelect={() => ws.closeMany("others", tab.id)}>Close other tabs</ContextMenuItem>
      <ContextMenuItem onSelect={() => ws.closeMany("saved", tab.id)}>Close saved tabs</ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => ws.openSearch(undefined, { newTab: true })}>
        <SearchIcon /> New search tab <MenuShortcut>Ctrl+Shift+F</MenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => ws.reopen()}>
        <RotateCcwIcon /> Reopen closed tab <MenuShortcut>Ctrl+Shift+T</MenuShortcut>
      </ContextMenuItem>
    </>
  );
}

function TabMenuItems({ tab, gist }: { tab: Tab; gist?: GistSummary }) {
  const ws = useWorkspace.getState();
  return (
    <>
      <ContextMenuItem onSelect={() => void ws.close(tab.id)}>
        <XIcon /> Close <MenuShortcut>Ctrl+W</MenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => ws.closeMany("others", tab.id)}>Close other tabs</ContextMenuItem>
      <ContextMenuItem onSelect={() => ws.closeMany("right", tab.id)}>Close tabs to the right</ContextMenuItem>
      <ContextMenuItem onSelect={() => ws.closeMany("saved", tab.id)}>Close saved tabs</ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => ws.pin(tab.id, !tab.pinned)}>
        {tab.pinned ? <PinOffIcon /> : <PinIcon />} {tab.pinned ? "Unpin tab" : "Pin tab"}
      </ContextMenuItem>
      {tab.preview && <ContextMenuItem onSelect={() => ws.promote(tab.id)}>Keep open (not a preview)</ContextMenuItem>}
      {gist && (
        <>
          <ContextMenuItem
            onSelect={() => {
              const ex = useExplorer.getState();
              ex.setScope(gist.isMine ? "mine" : "starred");
              ex.patchScope({ libQuery: "" });
              ex.setCursor(gist.id);
              useWorkspace.getState().openLibrary();
              setTimeout(() => document.getElementById(`lib-${gist.id}`)?.scrollIntoView({ block: "center" }), 80);
            }}
          >
            <LocateFixedIcon /> Show in Library
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => api.openExternal(gist.htmlUrl).catch(reportError)}>
            <ExternalLinkIcon /> Open on GitHub
          </ContextMenuItem>
        </>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => ws.reopen()}>
        <RotateCcwIcon /> Reopen closed tab <MenuShortcut>Ctrl+Shift+T</MenuShortcut>
      </ContextMenuItem>
    </>
  );
}

const TabItem = React.memo(function TabItem({
  tab,
  gist,
  active,
  dirty,
  draftDesc,
  showExt,
  index,
  separator,
  onDragStart,
  onDropAt,
}: {
  tab: Tab;
  gist?: GistSummary;
  active: boolean;
  dirty: boolean;
  draftDesc?: string;
  showExt: boolean;
  index: number;
  /** Thin divider on the right (hidden next to the active tab, like Chrome). */
  separator: boolean;
  onDragStart: (id: string) => void;
  onDropAt: (index: number) => void;
}) {
  const ws = useWorkspace.getState();
  const title = tabTitle(tab, gist, draftDesc, showExt);
  const library = tab.kind === "library";
  const lang = tab.kind === "gist" && gist ? (primaryLanguage(gist) ?? "Text") : null;
  const tip = `${title}${lang ? ` · ${lang}` : ""}${tab.pinned && !library ? " · pinned" : ""}`;
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={ref}
          role="tab"
          id={`tab-${tab.id}`}
          aria-selected={active}
          aria-controls="tab-panel"
          tabIndex={active ? 0 : -1}
          draggable={!library}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", tab.id);
            onDragStart(tab.id);
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            onDropAt(index);
          }}
          onClick={() => ws.activate(tab.id)}
          onDoubleClick={() => tab.preview && ws.promote(tab.id)}
          onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          onAuxClick={(e) => {
            if (e.button === 1 && !library) void ws.close(tab.id);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") ws.activate(tab.id);
          }}
          // The full title (and language) is always in the tooltip and the accessible name, however narrow the tab.
          title={tab.preview ? `${tip} — preview (replaced by the next gist you open; double-click to keep)` : tip}
          aria-label={library ? "Library" : `${title}${tab.pinned ? " (pinned)" : ""}${tab.preview ? " (preview)" : ""}${dirty ? " (unsaved changes)" : ""}`}
          className={cn(
            "group relative flex h-[34px] cursor-default items-center gap-[7px] rounded-t-[8px] text-[13px] text-muted-foreground outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            library
              ? "w-[44px] shrink-0 justify-center px-0"
              : tab.pinned
                ? "max-w-[150px] shrink-0 px-[10px]"
                : // 1.2.1: the active tab widens to its title (up to 320 px); the others stay 132–232 px.
                  active
                  ? "max-w-[320px] min-w-[132px] flex-none pr-[6px] pl-[10px]"
                  : "min-w-[132px] flex-[0_1_232px] pr-[6px] pl-[10px]",
            active ? "bg-background font-medium text-foreground" : "hover:bg-row-hover hover:text-foreground",
          )}
        >
          {separator && <span aria-hidden className="pointer-events-none absolute top-[10px] right-0 h-[14px] w-px bg-border group-hover:opacity-0" />}
          <TabIcon tab={tab} gist={gist} className={library ? cn("size-[15px]", active && "text-primary") : undefined} />
          {library && <span className="sr-only">Library</span>}
          {tab.pinned && !library && (
            <>
              <span className={cn("min-w-0 truncate", tab.preview && "italic")}>{title}</span>
              <span aria-hidden className="size-[5px] shrink-0 rounded-full bg-tertiary" />
            </>
          )}
          {!tab.pinned && (
            <>
              <span className={cn("min-w-0 flex-1 truncate", tab.preview && "italic")}>
                {title}
                {tab.preview && <span className="sr-only"> (preview)</span>}
                {dirty && <span className="sr-only"> (unsaved changes)</span>}
              </span>
              {/* Mouse affordance (tabs may not contain focusable controls);
                  keyboard users close with Ctrl+W or the context menu. */}
              <span
                role="presentation"
                aria-hidden
                title={dirty ? "Unsaved changes — close" : "Close (Ctrl+W)"}
                onClick={(e) => {
                  e.stopPropagation();
                  void ws.close(tab.id);
                }}
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-[4px] text-muted-foreground hover:bg-foreground/10 hover:text-foreground",
                  !active && !dirty && "opacity-0 group-hover:opacity-100",
                )}
              >
                {dirty ? (
                  <>
                    <span className="size-2 rounded-full bg-amber-500 group-hover:hidden" />
                    <XIcon className="hidden size-3.5 group-hover:block" />
                  </>
                ) : (
                  <XIcon className="size-3.5" />
                )}
              </span>
            </>
          )}
          {tab.pinned && dirty && <span className="absolute top-1.5 right-1 size-1.5 rounded-full bg-amber-500" />}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56">{library ? <LibraryMenuItems tab={tab} /> : <TabMenuItems tab={tab} gist={gist} />}</ContextMenuContent>
    </ContextMenu>
  );
});

export function TabStrip({ crowded = false }: { crowded?: boolean }) {
  const tabs = useWorkspace((s) => s.tabs);
  const activeId = useWorkspace((s) => s.activeId);
  const drafts = useDrafts((s) => s.drafts);
  const showExt = useSettings((s) => s.settings.showExtensions);
  const gistMap = useGistMap();
  const dragId = React.useRef<string | null>(null);
  const ws = useWorkspace.getState();
  const scroller = React.useRef<HTMLDivElement>(null);
  const activeIndex = tabs.findIndex((t) => t.id === activeId);
  // Extra tabs scroll (with a fade at the cut edge) instead of shrinking to a few letters.
  const [edges, setEdges] = React.useState({ left: false, right: false });
  const measure = React.useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEdges((p) => (p.left === left && p.right === right ? p : { left, right }));
  }, []);
  React.useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    measure();
    return () => ro.disconnect();
  }, [measure]);
  React.useEffect(measure, [tabs.length, measure]);
  const overflow = edges.left || edges.right;
  const fade = edges.left && edges.right ? "linear-gradient(to right, transparent, #000 28px, #000 calc(100% - 28px), transparent)" : edges.left ? "linear-gradient(to right, transparent, #000 28px)" : edges.right ? "linear-gradient(to right, #000 calc(100% - 28px), transparent)" : undefined;

  return (
    <div className="flex h-full min-w-0 flex-1 items-end gap-0.5 pl-1">
      <div
        ref={scroller}
        role="tablist"
        aria-label="Open tabs"
        className="flex min-w-0 items-end overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={fade ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
        onScroll={measure}
        onWheel={(e) => {
          if (scroller.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) scroller.current.scrollLeft += e.deltaY;
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            ws.cycle(e.key === "ArrowRight" ? 1 : -1);
            requestAnimationFrame(() => document.getElementById(`tab-${useWorkspace.getState().activeId}`)?.focus());
          }
        }}
      >
        {tabs.map((t, i) => {
          const d = t.draftId ? drafts[t.draftId] : undefined;
          return (
            <TabItem
              key={t.id}
              tab={t}
              index={i}
              gist={t.gistId ? gistMap.get(t.gistId) : undefined}
              active={t.id === activeId}
              dirty={!!d && isDraftDirty(d)}
              draftDesc={d?.description}
              showExt={showExt}
              separator={i !== activeIndex && i + 1 !== activeIndex}
              onDragStart={(id) => (dragId.current = id)}
              onDropAt={(idx) => {
                if (dragId.current) ws.move(dragId.current, idx);
                dragId.current = null;
              }}
            />
          );
        })}
      </div>
      <DropdownMenu>
        <Tooltip content="All tabs" shortcut="Ctrl+Shift+A">
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className={cn("mb-[4px] shrink-0 text-muted-foreground", (crowded || overflow) && "w-auto gap-0.5 px-1.5 text-[12px] font-normal")}
              aria-label={`All tabs (${tabs.length})`}
            >
              {(crowded || overflow) && <span className="tabular-nums">{tabs.length}</span>}
              <ChevronDownIcon className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel>{tabs.length} open tabs</DropdownMenuLabel>
          {tabs.map((t) => {
            const d = t.draftId ? drafts[t.draftId] : undefined;
            const g = t.gistId ? gistMap.get(t.gistId) : undefined;
            return (
              <DropdownMenuItem key={t.id} onSelect={() => ws.activate(t.id)} className={cn(t.id === activeId && "bg-accent/60")}>
                <TabIcon tab={t} gist={g} />
                <span className={cn("min-w-0 flex-1 truncate", t.preview && "italic")}>{tabTitle(t, g, d?.description)}</span>
                {t.pinned && <PinIcon className="size-3" />}
                {tabIsDirty(t) && <span className="size-1.5 rounded-full bg-amber-500" />}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => ws.reopen()}>
            <RotateCcwIcon /> Reopen closed tab <MenuShortcut>Ctrl+Shift+T</MenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tooltip content="New search tab" shortcut="Ctrl+Shift+F">
        <Button variant="ghost" size="icon-sm" className="mb-[4px] ml-0.5 shrink-0 text-muted-foreground" aria-label="New search tab" onClick={() => ws.openSearch(undefined, { newTab: true })}>
          <PlusIcon />
        </Button>
      </Tooltip>
    </div>
  );
}
