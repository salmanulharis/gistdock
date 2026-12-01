import * as React from "react";
import { BookmarkIcon, FileIcon, MessageSquareIcon, MoreHorizontalIcon, SearchIcon, StarIcon } from "lucide-react";
import { cn, formatDate, relativeTime } from "@/lib/utils";
import { fileLanguage, gistTitle, primaryLanguage } from "@/lib/gist";
import type { ContentHit, CopyMode, GistSummary } from "@/lib/types";
import { useGistDetail } from "@/hooks/queries";
import { useCopy } from "@/hooks/useCopy";
import { useSettings } from "@/stores/settings";
import { CodePreview, LanguageLabel, VisibilityBadge } from "./common";
import { CopyButton, contextParts, dropdownParts } from "./CopyButton";
import { GistMenuItems } from "./GistActions";
import { Button } from "./ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "./ui/menu";
import { Skeleton, Tooltip } from "./ui/misc";

export function GistContextMenu({ gist, children }: { gist: GistSummary; children: React.ReactNode }) {
  const { copy } = useCopy();
  const onCopy = (mode: CopyMode, filename?: string | null) => void copy(gist.id, mode, filename, { toast: true });
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-60">
        <GistMenuItems gist={gist} parts={contextParts} includeCopy onCopy={onCopy} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function GistMoreMenu({ gist, className, leading }: { gist: GistSummary; className?: string; leading?: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className={className}
          aria-label="More actions"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60" onClick={(e) => e.stopPropagation()}>
        {leading}
        <GistMenuItems gist={gist} parts={dropdownParts as typeof contextParts} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PreviewBlock({ gist }: { gist: GistSummary }) {
  const showPreviews = useSettings((s) => s.settings.showPreviews);
  const needFetch = showPreviews && !gist.preview && gist.files.length > 0;
  const { data, isLoading, isError } = useGistDetail(gist, needFetch);
  const first = gist.files[0];
  if (!showPreviews || !first) return null;
  let code = gist.preview;
  if (!code && data) {
    const c = data.files[0]?.content ?? "";
    code = c.split("\n").slice(0, 14).join("\n").slice(0, 1200);
  }
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden rounded-md border bg-code px-2.5 py-2">
      {code ? (
        <CodePreview code={code} filename={first.filename} language={fileLanguage(first)} className="preview-fade h-full" />
      ) : isLoading ? (
        <div className="space-y-1.5">
          <Skeleton className="h-2.5 w-3/4" />
          <Skeleton className="h-2.5 w-1/2" />
          <Skeleton className="h-2.5 w-2/3" />
          <Skeleton className="h-2.5 w-1/3" />
        </div>
      ) : (
        <p className="text-[12px] text-muted-foreground">{isError ? "Preview unavailable offline" : "No preview"}</p>
      )}
    </div>
  );
}

export const GistCard = React.memo(function GistCard({
  gist,
  selected,
  onSelect,
  onOpen,
  hit,
}: {
  gist: GistSummary;
  selected: boolean;
  onSelect: (id: string, e: React.MouseEvent) => void;
  onOpen: (id: string) => void;
  hit?: ContentHit;
}) {
  const lang = primaryLanguage(gist);
  const title = gistTitle(gist);
  const subtitle = gist.description.trim() ? gist.files[0]?.filename : null;
  return (
    <GistContextMenu gist={gist}>
      <article
        role="button"
        tabIndex={-1}
        aria-selected={selected}
        onClick={(e) => onSelect(gist.id, e)}
        onAuxClick={(e) => e.button === 1 && onSelect(gist.id, e)}
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onDoubleClick={() => onOpen(gist.id)}
        className={cn(
          "group flex h-full flex-col gap-2 rounded-lg border bg-card p-[var(--pad)] text-left shadow-xs transition-[border-color,box-shadow] hover:border-foreground/20 hover:shadow-sm",
          selected && "border-primary/60 ring-2 ring-primary/20 hover:border-primary/60",
        )}
      >
        <header className="flex items-center gap-2">
          <LanguageLabel language={lang} className="min-w-0" />
          <VisibilityBadge isPublic={gist.public} compact />
          {gist.favorite && (
            <Tooltip content="Bookmarked (Favorites)">
              <BookmarkIcon className="size-3.5 shrink-0 fill-primary text-primary" />
            </Tooltip>
          )}
          {gist.isStarred && (
            <Tooltip content="Starred">
              <StarIcon className="size-3.5 shrink-0 fill-amber-400 text-amber-400" />
            </Tooltip>
          )}
          <div className="ml-auto flex items-center gap-0.5">
            <GistMoreMenu gist={gist} className="opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100" />
            <CopyButton gist={gist} />
          </div>
        </header>

        <div className="min-w-0 space-y-0.5">
          <h3 className="line-clamp-2 text-[13.5px] leading-snug font-semibold break-words" title={title}>
            {title}
          </h3>
          {hit?.text ? (
            <p className="flex min-w-0 items-center gap-1 font-mono text-[12px] text-primary">
              <SearchIcon className="size-3 shrink-0" />
              <span className="truncate">
                {hit.filename}:{hit.line} {hit.text}
              </span>
            </p>
          ) : subtitle ? (
            <p className="truncate font-mono text-[12px] text-muted-foreground">
              {subtitle}
              {gist.files.length > 1 && <span className="font-sans"> +{gist.files.length - 1} more</span>}
            </p>
          ) : null}
          {gist.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {gist.tags.slice(0, 4).map((t) => (
                <span key={t} className="rounded bg-primary/8 px-1.5 text-[12px] text-primary">
                  #{t}
                </span>
              ))}
            </div>
          )}
        </div>

        <PreviewBlock gist={gist} />

        <footer className="flex items-center gap-3 text-[12px] text-muted-foreground">
          <span className="inline-flex items-center gap-1" title={`${gist.files.length} files`}>
            <FileIcon className="size-3" />
            {gist.files.length}
          </span>
          <span className="inline-flex items-center gap-1" title={`${gist.comments} comments`}>
            <MessageSquareIcon className="size-3" />
            {gist.comments}
          </span>
          <span className="ml-auto truncate" title={`Created ${formatDate(gist.createdAt, true)} · Updated ${formatDate(gist.updatedAt, true)}`}>
            Created {formatDate(gist.createdAt)} · Updated {relativeTime(gist.updatedAt)}
          </span>
        </footer>
      </article>
    </GistContextMenu>
  );
});
