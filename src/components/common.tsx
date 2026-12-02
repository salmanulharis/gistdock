import * as React from "react";
import { AlertTriangleIcon, GlobeIcon, LockIcon, type LucideIcon, RefreshCwIcon, WifiOffIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { languageBadge, languageColor } from "@/lib/languages";
import { cachedSegments, highlightSegments, type Segment } from "@/lib/highlight";
import { Badge, Tooltip } from "./ui/misc";
import { Button } from "./ui/button";
import type { AppError } from "@/lib/ipc";

export function LanguageDot({ language, className }: { language: string | null | undefined; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/10", className)}
      style={{ backgroundColor: languageColor(language) }}
    />
  );
}

export function LanguageLabel({ language, className }: { language: string | null | undefined; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 text-[12px] text-muted-foreground", className)}>
      <LanguageDot language={language} />
      <span className="truncate">{language ?? "Text"}</span>
    </span>
  );
}

export function Avatar({ src, login, size = 20, className }: { src?: string | null; login?: string | null; size?: number; className?: string }) {
  const [failed, setFailed] = React.useState(false);
  const initials = (login ?? "?").slice(0, 1).toUpperCase();
  const url = src && !failed ? `${src}${src.includes("?") ? "&" : "?"}s=${size * 2}` : null;
  return url ? (
    <img
      src={url}
      alt={login ?? ""}
      width={size}
      height={size}
      draggable={false}
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-full bg-muted object-cover", className)}
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground", className)}
      style={{ width: size, height: size }}
    >
      {initials}
    </span>
  );
}

export function VisibilityBadge({ isPublic, compact }: { isPublic: boolean; compact?: boolean }) {
  return (
    <Tooltip
      content={
        isPublic
          ? "Public — listed on your profile and discoverable"
          : "Secret — unlisted, but anyone with the link can view it"
      }
    >
      <Badge variant={isPublic ? "public" : "secret"}>
        {isPublic ? <GlobeIcon /> : <LockIcon />}
        {!compact && (isPublic ? "Public" : "Secret")}
      </Badge>
    </Tooltip>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center", className)}>
      <Icon className="size-6 text-muted-foreground" strokeWidth={1.6} aria-hidden />
      <div className="space-y-1">
        <p className="text-[13px] font-semibold">{title}</p>
        {description && <p className="mx-auto max-w-sm text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: AppError | Error | null; onRetry?: () => void; className?: string }) {
  const kind = (error as AppError | null)?.kind;
  const offline = kind === "offline";
  return (
    <EmptyState
      className={className}
      icon={offline ? WifiOffIcon : AlertTriangleIcon}
      title={offline ? "You're offline" : kind === "not_found" ? "Not found" : "Couldn't load this"}
      description={offline ? "This content hasn't been cached yet. Connect to the internet and try again." : error?.message}
      action={
        onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCwIcon /> Try again
          </Button>
        )
      }
    />
  );
}

/** Syntax-highlighted, non-interactive code snippet (for cards and previews). */
export const CodePreview = React.memo(function CodePreview({
  code,
  filename,
  language,
  className,
}: {
  code: string;
  filename: string;
  language: string | null;
  className?: string;
}) {
  const key = `${filename}|${language}|${code}`;
  const [segs, setSegs] = React.useState<Segment[] | undefined>(() => cachedSegments(key));
  React.useEffect(() => {
    let alive = true;
    const cached = cachedSegments(key);
    if (cached) setSegs(cached);
    else highlightSegments(code, filename, language).then((s) => alive && setSegs(s));
    return () => {
      alive = false;
    };
  }, [key, code, filename, language]);
  return (
    <pre className={cn("overflow-hidden font-mono text-[12px] leading-[1.55] whitespace-pre text-foreground/85", className)}>
      <code>{segs ? segs.map(([t, c], i) => (c ? <span key={i} className={c}>{t}</span> : t)) : code}</code>
    </pre>
  );
});

/** Vertical drag handle for resizable panes. */
export function Splitter({
  onDrag,
  onDragEnd,
  onReset,
  label,
  className,
}: {
  onDrag: (dx: number) => void;
  onDragEnd?: () => void;
  /** Double-click restores the default width. */
  onReset?: () => void;
  label?: string;
  className?: string;
}) {
  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    let last = e.clientX;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      onDrag(ev.clientX - last);
      last = ev.clientX;
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
      onDragEnd?.();
    };
    document.body.style.cursor = "col-resize";
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title={onReset ? "Drag to resize · double-click to reset" : undefined}
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
      className={cn("drag-handle group relative z-10 w-1 shrink-0 -mx-0.5", className)}
    >
      <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-primary/50" />
    </div>
  );
}

export function SectionHeader({ title, count, children }: { title: string; count?: number; children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-[13px] font-semibold">
        {title}
        {count !== undefined && <span className="ml-1.5 font-normal text-muted-foreground">{count.toLocaleString()}</span>}
      </h3>
      {children}
    </div>
  );
}

/**
 * Small square language badge ("MD", "SQL", "PY"…) tinted with the language
 * color. Decorative: the row/tab text carries the meaning.
 */
export function LangBadge({ language, className }: { language: string | null | undefined; className?: string }) {
  const c = languageColor(language ?? "Text");
  const label = languageBadge(language);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex h-[18px] w-[22px] shrink-0 items-center justify-center overflow-hidden rounded-[4px] text-[7.5px] leading-none font-bold tracking-[0.01em]",
        className,
      )}
      style={{
        backgroundColor: `color-mix(in oklab, ${c} 15%, var(--background))`,
        color: `color-mix(in oklab, ${c} 40%, var(--foreground))`,
      }}
    >
      {label}
    </span>
  );
}
