import * as React from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  CodeIcon,
  CopyIcon,
  FileIcon,
  FilesIcon,
  Link2Icon,
  LinkIcon,
  Loader2Icon,
  SquareCodeIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { CopyMode, GistSummary } from "@/lib/types";
import { useCopy } from "@/hooks/useCopy";
import { useSettings } from "@/stores/settings";
import { Button } from "./ui/button";
import {
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  MenuShortcut,
} from "./ui/menu";
import { Tooltip } from "./ui/misc";
import { LanguageDot } from "./common";
import { fileLanguage } from "@/lib/gist";

type CopyFn = (mode: CopyMode, filename?: string | null) => void;

interface MenuParts {
  Item: React.ComponentType<React.ComponentProps<typeof DropdownMenuItem>>;
  Label: React.ComponentType<React.ComponentProps<typeof DropdownMenuLabel>>;
  Separator: React.ComponentType<React.ComponentProps<typeof DropdownMenuSeparator>>;
  Sub: React.ComponentType<{ children: React.ReactNode }>;
  SubTrigger: React.ComponentType<React.ComponentProps<typeof DropdownMenuSubTrigger>>;
  SubContent: React.ComponentType<React.ComponentProps<typeof DropdownMenuSubContent>>;
}

export const dropdownParts: MenuParts = {
  Item: DropdownMenuItem,
  Label: DropdownMenuLabel,
  Separator: DropdownMenuSeparator,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
};

export const contextParts: MenuParts = {
  Item: ContextMenuItem as MenuParts["Item"],
  Label: ContextMenuLabel as MenuParts["Label"],
  Separator: ContextMenuSeparator as MenuParts["Separator"],
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger as MenuParts["SubTrigger"],
  SubContent: ContextMenuSubContent as MenuParts["SubContent"],
};

/** All copy options for a gist. Shared by dropdowns and context menus. */
export function CopyMenuItems({
  gist,
  onCopy,
  parts = dropdownParts,
  showFiles = true,
}: {
  gist: GistSummary;
  onCopy: CopyFn;
  parts?: MenuParts;
  showFiles?: boolean;
}) {
  const { Item, Label, Separator, Sub, SubTrigger, SubContent } = parts;
  const multi = gist.files.length > 1;
  return (
    <>
      {multi && showFiles && (
        <>
          <Item onSelect={() => onCopy("all")}>
            <FilesIcon /> Copy all files
            <MenuShortcut>{gist.files.length}</MenuShortcut>
          </Item>
          <Label>Copy a single file</Label>
          {gist.files.slice(0, 12).map((f) => (
            <Item key={f.filename} onSelect={() => onCopy("file", f.filename)}>
              <LanguageDot language={fileLanguage(f)} className="mx-[3px] size-2" />
              <span className="max-w-[16rem] truncate font-mono text-[12px]">{f.filename}</span>
            </Item>
          ))}
          {gist.files.length > 12 && (
            <Sub>
              <SubTrigger>
                <FileIcon /> {gist.files.length - 12} more files
              </SubTrigger>
              <SubContent className="max-h-80">
                {gist.files.slice(12).map((f) => (
                  <Item key={f.filename} onSelect={() => onCopy("file", f.filename)}>
                    <span className="max-w-[16rem] truncate font-mono text-[12px]">{f.filename}</span>
                  </Item>
                ))}
              </SubContent>
            </Sub>
          )}
          <Separator />
        </>
      )}
      {!multi && (
        <Item onSelect={() => onCopy("file", gist.files[0]?.filename)}>
          <CopyIcon /> Copy raw content
        </Item>
      )}
      <Item onSelect={() => onCopy(multi ? "markdown_all" : "markdown")}>
        <SquareCodeIcon /> Copy as Markdown code block{multi ? "s" : ""}
      </Item>
      {multi && (
        <Sub>
          <SubTrigger>
            <CodeIcon /> Markdown for one file
          </SubTrigger>
          <SubContent className="max-h-80">
            {gist.files.map((f) => (
              <Item key={f.filename} onSelect={() => onCopy("markdown", f.filename)}>
                <span className="max-w-[16rem] truncate font-mono text-[12px]">{f.filename}</span>
              </Item>
            ))}
          </SubContent>
        </Sub>
      )}
      <Separator />
      <Item onSelect={() => onCopy("gist_url")}>
        <LinkIcon /> Copy gist URL
      </Item>
      {multi ? (
        <Sub>
          <SubTrigger>
            <Link2Icon /> Copy raw file URL
          </SubTrigger>
          <SubContent className="max-h-80">
            {gist.files.map((f) => (
              <Item key={f.filename} onSelect={() => onCopy("raw_url", f.filename)}>
                <span className="max-w-[16rem] truncate font-mono text-[12px]">{f.filename}</span>
              </Item>
            ))}
          </SubContent>
        </Sub>
      ) : (
        <Item onSelect={() => onCopy("raw_url", gist.files[0]?.filename)}>
          <Link2Icon /> Copy raw file URL
        </Item>
      )}
      <Item onSelect={() => onCopy("embed")}>
        <CodeIcon /> Copy embed code
      </Item>
    </>
  );
}

/**
 * The primary one-click copy control: a split button. The main part copies
 * immediately (single-file gists, or multi-file per the user's preference);
 * the chevron opens every copy option. When the preference is "ask", clicking
 * a multi-file gist opens the file picker instead.
 */
export function CopyButton({
  gist,
  size = "sm",
  className,
  label = true,
  filename,
  labelText = "Copy",
  primary: filled = false,
}: {
  gist: GistSummary;
  /** Filled accent style: the main action of the gist toolbar. */
  primary?: boolean;
  size?: "sm" | "default";
  className?: string;
  label?: boolean;
  /** Copy this specific file on click (used in the code viewer). */
  filename?: string;
  labelText?: string;
}) {
  const { copy, copied, busy } = useCopy();
  const multiPref = useSettings((s) => s.settings.copyMultiFile);
  const [open, setOpen] = React.useState(false);
  const multi = gist.files.length > 1 && !filename;
  const asks = multi && multiPref === "ask";

  const doCopy: CopyFn = (mode, fname) => void copy(gist.id, mode, fname);
  const primary = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (asks) setOpen(true);
    else doCopy(filename ? "file" : "auto", filename ?? null);
  };
  const isCopied = copied !== null;
  const h = filled ? "h-[32px]" : size === "sm" ? "h-7" : "h-8";
  const tip = filename
    ? `Copy ${filename}`
    : multi
      ? multiPref === "all"
        ? `Copy all ${gist.files.length} files`
        : multiPref === "first"
          ? `Copy ${gist.files[0].filename}`
          : "Choose what to copy"
      : "Copy file content";

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <div
        className={cn("inline-flex shrink-0 items-stretch rounded-md shadow-xs", className)}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Tooltip content={tip} shortcut={label ? undefined : "Ctrl+Shift+C"}>
          <Button
            variant={filled ? "default" : isCopied ? "secondary" : "outline"}
            className={cn(
              h,
              filled ? "rounded-r-none px-[12px] text-[13px] font-semibold shadow-none" : "rounded-r-none border-r-0 px-2 text-[12px] shadow-none",
              !filled && isCopied && "border border-emerald-500/40 text-emerald-600 dark:text-emerald-400",
            )}
            onClick={primary}
            aria-label={label ? `${isCopied ? "Copied!" : labelText} — ${tip}` : tip}
          >
            {busy ? (
              <Loader2Icon className="size-3.5 animate-spin" />
            ) : isCopied ? (
              <CheckIcon className="animate-copied size-3.5" />
            ) : (
              <CopyIcon className={filled ? "size-[15px]" : "size-3.5"} />
            )}
            {label && <span>{isCopied ? "Copied!" : labelText}</span>}
          </Button>
        </Tooltip>
        <DropdownMenuTrigger asChild>
          <Button
            variant={filled ? "default" : "outline"}
            className={cn(h, filled ? "ml-px w-7 rounded-l-none px-0 shadow-none" : "w-6 rounded-l-none px-0 shadow-none", !filled && isCopied && "border-emerald-500/40")}
            aria-label="More copy options"
            onClick={(e) => e.stopPropagation()}
          >
            <ChevronDownIcon className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
      </div>
      <DropdownMenuContent align="end" className="w-64" onClick={(e) => e.stopPropagation()}>
        <CopyMenuItems gist={gist} onCopy={doCopy} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Compact one-click copy for dense rows (explorer). Same semantics as the
 * split button's main action; for multi-file gists with the "ask" preference
 * it opens the file chooser. All other options are in the row's context menu.
 */
export function CompactCopyButton({ gist, className }: { gist: GistSummary; className?: string }) {
  const { copy, copied, busy } = useCopy();
  const multiPref = useSettings((s) => s.settings.copyMultiFile);
  const [open, setOpen] = React.useState(false);
  const asks = gist.files.length > 1 && multiPref === "ask";
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <span
          role="presentation"
          // Mouse affordance inside list rows (which are ARIA options and may not
          // contain focusable controls). It is shown on the keyboard-focused row;
          // keyboard users copy with Ctrl+Enter (named on the row) or the context menu.
          aria-hidden
          data-row-copy
          title={asks ? "Choose what to copy (Ctrl+Enter)" : "Copy (Ctrl+Enter)"}
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            if (asks) setOpen(true);
            else void copy(gist.id, "auto");
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          // Radix opens menus on pointer-down; one-click copy must not open it
          // (the chooser opens only for multi-file gists with "ask").
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              if (asks) setOpen(true);
              else void copy(gist.id, "auto");
            }
          }}
          className={cn(
            "inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground/70 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring outline-none",
            copied && "text-emerald-600 dark:text-emerald-400",
            className,
          )}
        >
          {busy ? <Loader2Icon className="size-3.5 animate-spin" /> : copied ? <CheckIcon className="animate-copied size-3.5" /> : <CopyIcon className="size-3.5" />}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64" onClick={(e) => e.stopPropagation()}>
        <CopyMenuItems gist={gist} onCopy={(m, f) => void copy(gist.id, m, f)} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * One-click copy for Library rows and cards: a quiet icon at rest that becomes
 * a filled "Copy" button on the hovered or selected row, then "Copied".
 * Same semantics as the split button's main action. Rendered as a
 * presentational span inside list options (keyboard: Ctrl+Enter or the context
 * menu); pass `asButton` where a real, focusable button is allowed (cards).
 */
export function RowCopyButton({
  gist,
  active,
  asButton,
  className,
  alwaysLabel,
}: {
  gist: GistSummary;
  /** The row is selected: show the filled button without hover. */
  active?: boolean;
  asButton?: boolean;
  className?: string;
  /** Always show the "Copy" text (cards). */
  alwaysLabel?: boolean;
}) {
  const { copy, copied, busy } = useCopy();
  const multiPref = useSettings((s) => s.settings.copyMultiFile);
  const [open, setOpen] = React.useState(false);
  const asks = gist.files.length > 1 && multiPref === "ask";
  const run = () => (asks ? setOpen(true) : void copy(gist.id, "auto"));
  const tip = asks ? "Choose what to copy" : gist.files.length > 1 ? `Copy (${multiPref === "all" ? `all ${gist.files.length} files` : gist.files[0].filename})` : "Copy";
  const done = copied !== null;
  const cls = cn(
    "inline-flex h-[30px] shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-[13px] whitespace-nowrap text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
    !done && !alwaysLabel && "group-hover:bg-primary group-hover:px-3 group-hover:font-medium group-hover:text-primary-foreground",
    !done && !alwaysLabel && active && "bg-primary px-3 font-medium text-primary-foreground",
    alwaysLabel && !done && "px-2.5 text-foreground shadow-[inset_0_0_0_1px_var(--border)] hover:bg-accent",
    done && "font-medium text-emerald-700 dark:text-emerald-400",
    className,
  );
  const body = (
    <>
      {busy ? <Loader2Icon className="size-[15px] animate-spin" /> : done ? <CheckIcon className="animate-copied size-[15px]" /> : <CopyIcon className="size-[15px]" />}
      <span className={cn(!done && !alwaysLabel && !active && "hidden group-hover:inline")}>{done ? "Copied" : "Copy"}</span>
    </>
  );
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        {asButton ? (
          <button
            type="button"
            aria-label={`Copy ${gist.description?.trim() || gist.files[0]?.filename || "gist"}`}
            title={tip}
            data-row-copy
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              run();
            }}
            onDoubleClick={stop}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                run();
              }
            }}
            className={cls}
          >
            {body}
          </button>
        ) : (
          <span
            role="presentation"
            aria-hidden
            data-row-copy
            title={`${tip} (Ctrl+Enter)`}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              run();
            }}
            onDoubleClick={stop}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
            }}
            className={cls}
          >
            {body}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64" onClick={stop}>
        <CopyMenuItems gist={gist} onCopy={(m, f) => void copy(gist.id, m, f)} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
