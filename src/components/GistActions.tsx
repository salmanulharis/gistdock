import * as React from "react";
import { toast } from "sonner";
import {
  CheckIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileJsonIcon,
  FileTextIcon,
  FolderPlusIcon,
  GitForkIcon,
  PanelRightOpenIcon,
  PencilIcon,
  BookmarkIcon,
  BookmarkMinusIcon,
  PlusIcon,
  SquarePlusIcon,
  StarIcon,
  StarOffIcon,
  TagIcon,
  Trash2Icon,
} from "lucide-react";
import { api } from "@/lib/ipc";
import { gistTitle } from "@/lib/gist";
import type { GistSummary } from "@/lib/types";
import { confirmAction, useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { editGist } from "@/features/GistTab";
import { invalidateLocal, reportError, useCollections, useDeleteGist, useFavorite, useStar } from "@/hooks/queries";
import { CopyMenuItems, contextParts } from "./CopyButton";
import { MenuShortcut } from "./ui/menu";

export function useGistActions() {
  const star = useStar();
  const fav = useFavorite();
  const del = useDeleteGist();

  return React.useMemo(
    () => ({
      open: (g: GistSummary) => useWorkspace.getState().openGist(g.id, "preview"),
      openInNewTab: (g: GistSummary) => useWorkspace.getState().openGist(g.id, "permanent"),
      openOnGitHub: (g: GistSummary) => api.openExternal(g.htmlUrl).catch(reportError),
      toggleStar: (g: GistSummary) => star.mutate({ id: g.id, starred: !g.isStarred }),
      toggleFavorite: (g: GistSummary) => fav.mutate({ id: g.id, favorite: !g.favorite }),
      edit: (g: GistSummary) => void editGist(g.id),
      fork: async (g: GistSummary) => {
        const ok = await confirmAction({
          title: "Fork this gist?",
          description: `A copy of "${gistTitle(g)}" will be created in your GitHub account with the same visibility.`,
          confirmLabel: "Fork",
        });
        if (!ok) return;
        try {
          const id = await api.forkGist(g.id);
          toast.success("Gist forked", { description: "The fork is now in My Gists." });
          invalidateLocal();
          setTimeout(() => useWorkspace.getState().openGist(id, "permanent"), 300);
        } catch (e) {
          reportError(e, "Could not fork gist");
        }
      },
      remove: async (g: GistSummary) => {
        const ok = await confirmAction({
          title: "Delete this gist permanently?",
          description: `"${gistTitle(g)}" will be deleted from GitHub, including its files, revisions and comments. This cannot be undone.`,
          confirmLabel: "Delete permanently",
          destructive: true,
        });
        if (ok) del.mutate(g.id);
      },
      download: async (g: GistSummary) => {
        try {
          const dir = await api.downloadGistFiles(g.id);
          if (dir) toast.success("Files saved", { description: dir });
        } catch (e) {
          reportError(e, "Download failed");
        }
      },
      exportAs: async (g: GistSummary, format: "json" | "markdown") => {
        try {
          const p = await api.exportGist(g.id, format);
          if (p) toast.success("Gist exported", { description: p });
        } catch (e) {
          reportError(e, "Export failed");
        }
      },
      toggleCollection: async (g: GistSummary, collectionId: number) => {
        const member = !g.collectionIds.includes(collectionId);
        try {
          await api.setCollectionMembership(collectionId, [g.id], member);
          invalidateLocal();
        } catch (e) {
          reportError(e);
        }
      },
      editTags: (g: GistSummary) => {
        const ws = useWorkspace.getState();
        ws.openGist(g.id, "permanent");
        const tab = useWorkspace.getState().tabs.find((t) => t.kind === "gist" && t.gistId === g.id);
        if (tab) ws.update(tab.id, { detailsOpen: true, detailsTab: "info" });
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
}

type Parts = typeof contextParts;

/** Full action list for a gist (context menu + "more" dropdown). */
export function GistMenuItems({
  gist,
  parts,
  includeCopy = false,
  onCopy,
  includeOpen = true,
}: {
  gist: GistSummary;
  parts: Parts;
  includeCopy?: boolean;
  onCopy?: (mode: import("@/lib/types").CopyMode, filename?: string | null) => void;
  includeOpen?: boolean;
}) {
  const a = useGistActions();
  const { data: collections } = useCollections();
  const manual = (collections ?? []).filter((c) => !c.smartFilter);
  const { Item, Separator, Sub, SubTrigger, SubContent, Label } = parts;
  return (
    <>
      {includeOpen && (
        <>
          <Item onSelect={() => a.open(gist)}>
            <PanelRightOpenIcon /> Open
            <MenuShortcut>Enter</MenuShortcut>
          </Item>
          <Item onSelect={() => a.openInNewTab(gist)}>
            <SquarePlusIcon /> Open in new tab
            <MenuShortcut>Alt+Enter</MenuShortcut>
          </Item>
        </>
      )}
      <Item onSelect={() => a.openOnGitHub(gist)}>
        <ExternalLinkIcon /> Open on GitHub
      </Item>
      {includeCopy && onCopy && (
        <>
          <Separator />
          <Sub>
            <SubTrigger>
              <FileTextIcon /> Copy
            </SubTrigger>
            <SubContent className="w-64">
              <CopyMenuItems gist={gist} onCopy={onCopy} parts={parts} />
            </SubContent>
          </Sub>
        </>
      )}
      <Separator />
      <Item onSelect={() => a.toggleStar(gist)}>
        {gist.isStarred ? <StarOffIcon /> : <StarIcon />}
        {gist.isStarred ? "Unstar" : "Star on GitHub"}
      </Item>
      <Item onSelect={() => a.toggleFavorite(gist)}>
        {gist.favorite ? <BookmarkMinusIcon /> : <BookmarkIcon />}
        {gist.favorite ? "Remove bookmark" : "Bookmark (Favorites)"}
        <MenuShortcut>Ctrl+D</MenuShortcut>
      </Item>
      <Sub>
        <SubTrigger>
          <FolderPlusIcon /> Add to collection
        </SubTrigger>
        <SubContent className="w-56">
          {manual.length === 0 && <Label>No collections yet</Label>}
          {manual.map((c) => (
            <Item
              key={c.id}
              onSelect={(e) => {
                e.preventDefault();
                a.toggleCollection(gist, c.id);
              }}
            >
              {gist.collectionIds.includes(c.id) ? <CheckIcon /> : <span className="size-4" />}
              <span className="truncate">{c.name}</span>
            </Item>
          ))}
          <Separator />
          <Item onSelect={() => useUi.setState({ collectionDialog: { mode: "create", addGistId: gist.id } })}>
            <PlusIcon /> New collection…
          </Item>
        </SubContent>
      </Sub>
      <Item onSelect={() => a.editTags(gist)}>
        <TagIcon /> Edit tags…
      </Item>
      <Separator />
      {gist.isMine ? (
        <Item onSelect={() => a.edit(gist)}>
          <PencilIcon /> Edit gist
          <MenuShortcut>Ctrl+E</MenuShortcut>
        </Item>
      ) : (
        <Item onSelect={() => a.fork(gist)}>
          <GitForkIcon /> Fork to my account
        </Item>
      )}
      <Item onSelect={() => a.download(gist)}>
        <DownloadIcon /> Download files…
      </Item>
      <Sub>
        <SubTrigger>
          <FileJsonIcon /> Export
        </SubTrigger>
        <SubContent>
          <Item onSelect={() => a.exportAs(gist, "json")}>
            <FileJsonIcon /> As JSON…
          </Item>
          <Item onSelect={() => a.exportAs(gist, "markdown")}>
            <FileTextIcon /> As Markdown…
          </Item>
        </SubContent>
      </Sub>
      {gist.isMine && (
        <>
          <Separator />
          <Item variant="destructive" onSelect={() => a.remove(gist)}>
            <Trash2Icon /> Delete permanently…
          </Item>
        </>
      )}
    </>
  );
}
